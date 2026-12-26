/**
 * Credential resolution for the service commands.
 *
 * Every variable is looked up in two places, in this order:
 *
 * 1. The environment (including a `.env` in the working directory), as before.
 * 2. The per-user credentials file: `$AF_CREDENTIALS_FILE`, else
 *    `$XDG_CONFIG_HOME/artifex/credentials.env`, else
 *    `~/.config/artifex/credentials.env`. It uses the same `KEY=value` names as
 *    the environment.
 *
 * So the environment wins, variable by variable, and the file fills in what the
 * environment leaves unset. It behaves like a `.env` shared by every directory,
 * with one difference: its values are kept in this module and never copied into
 * `process.env`, so child processes and anything that dumps the environment
 * never see them.
 *
 * Like ssh, the file is refused when other users can read or write it, or when
 * it is not owned by the current user. A default file that is missing, or that
 * this process is not allowed to open, is simply not used.
 */

import {
    closeSync,
    constants,
    fstatSync,
    openSync,
    readFileSync,
    realpathSync,
    statSync,
} from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { parseEnvContent } from './env.ts';

export type ServiceName = 'atlassian' | 'bitbucket' | 'jenkins' | 'sonar';

/** Where one value was read from. */
export type CredentialSource = 'env' | 'file';

interface ServiceSpec {
    /** Name shown by `af auth status`. */
    label: string;
    /** Each value's variable names, the preferred one first, then fallbacks. */
    keys: Record<string, readonly string[]>;
}

export const SERVICES: Record<ServiceName, ServiceSpec> = {
    atlassian: {
        label: 'Atlassian (Jira, Confluence)',
        keys: {
            baseUrl: ['ATLASSIAN_BASE_URL', 'JIRA_BASE_URL'],
            email: ['ATLASSIAN_EMAIL', 'JIRA_EMAIL'],
            apiToken: ['ATLASSIAN_API_TOKEN', 'JIRA_API_TOKEN'],
        },
    },
    bitbucket: {
        label: 'Bitbucket Cloud',
        keys: {
            username: ['BITBUCKET_USERNAME', 'ATLASSIAN_EMAIL', 'JIRA_EMAIL'],
            apiToken: ['BITBUCKET_API_TOKEN', 'BITBUCKET_APP_PASSWORD'],
        },
    },
    jenkins: {
        label: 'Jenkins',
        keys: {
            baseUrl: ['JENKINS_BASE_URL'],
            user: ['JENKINS_USER'],
            apiToken: ['JENKINS_API_TOKEN'],
        },
    },
    sonar: {
        label: 'SonarQube',
        keys: {
            token: ['SONAR_TOKEN'],
            baseUrl: ['SONAR_BASE_URL'],
        },
    },
};

export const SERVICE_NAMES = Object.keys(SERVICES) as ServiceName[];

export interface ResolvedCredentials {
    service: ServiceName;
    /** Values by key (`baseUrl`, `apiToken`, …); empty strings count as unset. */
    values: Record<string, string | undefined>;
    /** The variable name each value was read from, by key. */
    from: Record<string, string | undefined>;
    /** Whether each value came from the environment or the credentials file, by key. */
    sources: Record<string, CredentialSource | undefined>;
}

export interface CredentialsFile {
    path: string;
    /** Permission bits, e.g. 0o600. */
    mode: number;
    values: Map<string, string>;
}

/** A credentials file that exists but cannot be used. */
export class CredentialsFileError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'CredentialsFileError';
    }
}

/**
 * Where the credentials file is looked for. `explicit` is true when the path
 * came from `AF_CREDENTIALS_FILE`, in which case a missing file is an error.
 * Always reads `process.env`, never a test's injected environment, so that a
 * test can never pick up a developer's real file by passing a bare `env`.
 */
export function credentialsFilePath(): { path: string; explicit: boolean } {
    const override = process.env.AF_CREDENTIALS_FILE;
    if (override) {
        return { path: override, explicit: true };
    }
    const xdg = process.env.XDG_CONFIG_HOME;
    const configHome = xdg && isAbsolute(xdg) ? xdg : join(homedir(), '.config');
    return { path: join(configHome, 'artifex', 'credentials.env'), explicit: false };
}

interface FileState {
    file: CredentialsFile | null;
    /** Why the default file could not be opened, when that is why it is not used. */
    unreadable?: string;
}

// Keyed by path, so a test that points AF_CREDENTIALS_FILE elsewhere re-reads.
const fileCache = new Map<string, FileState>();

/** Forget the files read so far (used by tests). */
export function resetCredentialsCache(): void {
    fileCache.clear();
}

function fileState(): FileState {
    const { path, explicit } = credentialsFilePath();
    let state = fileCache.get(path);
    if (!state) {
        state = readCredentialsFile(path, explicit);
        fileCache.set(path, state);
    }
    return state;
}

/**
 * Read the credentials file, or return null when there is none to use: the
 * default file does not exist, or this process may not open it.
 * Throws CredentialsFileError when the file is unsafe (see the checks below),
 * or when AF_CREDENTIALS_FILE names a file that is missing or cannot be opened.
 */
export function loadCredentialsFile(): CredentialsFile | null {
    return fileState().file;
}

/**
 * Why the default credentials file is not in use although something is in its
 * place: the open error. Undefined when the file was read or does not exist.
 */
export function credentialsFileUnreadable(): string | undefined {
    return fileState().unreadable;
}

function readCredentialsFile(path: string, explicit: boolean): FileState {
    let fd: number;
    try {
        // O_NONBLOCK so that a FIFO at the path cannot hang the command.
        fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        const missing = code === 'ENOENT' || code === 'ENOTDIR';
        if (explicit) {
            throw new CredentialsFileError(
                missing
                    ? `AF_CREDENTIALS_FILE is set to ${path}, which does not exist.`
                    : `Cannot read the credentials file ${path}: ${(err as Error).message}`,
            );
        }
        if (missing) return { file: null };
        // The default path, and this process may not open it: a home directory
        // of another user (a CI container), or a sandbox that hides the file.
        // The environment still works, so this is not an error by itself.
        if (code === 'EACCES' || code === 'EPERM') {
            return { file: null, unreadable: (err as Error).message };
        }
        throw new CredentialsFileError(
            `Cannot read the credentials file ${path}: ${(err as Error).message}`,
        );
    }

    try {
        const stats = fstatSync(fd);
        if (!stats.isFile()) {
            throw new CredentialsFileError(`The credentials file ${path} is not a regular file.`);
        }
        const mode = stats.mode & 0o777;
        if (process.platform !== 'win32') {
            const uid = typeof process.getuid === 'function' ? process.getuid() : undefined;
            if (uid !== undefined && stats.uid !== uid) {
                throw new CredentialsFileError(
                    `The credentials file ${path} is owned by uid ${stats.uid}, not by the current user (uid ${uid}).`,
                );
            }
            if (mode & 0o077) {
                throw new CredentialsFileError(
                    `The credentials file ${path} can be read or written by other users ` +
                        `(mode ${mode.toString(8).padStart(3, '0')}). Restrict it with:\n` +
                        `  chmod 600 ${path}`,
                );
            }
        }
        return { file: { path, mode, values: parseEnvContent(readFileSync(fd, 'utf-8')) } };
    } finally {
        closeSync(fd);
    }
}

/**
 * Every place a credentials file can be: the one in use, and the default
 * locations that AF_CREDENTIALS_FILE, XDG_CONFIG_HOME or HOME would otherwise
 * hide. Whoever starts af chooses those variables, so the guard below must not
 * depend on them: the home directory is also taken from the user database.
 */
export function credentialsFileLocations(): string[] {
    const paths = new Set<string>([credentialsFilePath().path]);
    const xdg = process.env.XDG_CONFIG_HOME;
    if (xdg && isAbsolute(xdg)) paths.add(join(xdg, 'artifex', 'credentials.env'));
    const homes = [homedir()];
    try {
        homes.push(userInfo().homedir);
    } catch {
        // No entry for this user (some containers); HOME is all there is.
    }
    for (const home of homes) {
        if (home) paths.add(join(home, '.config', 'artifex', 'credentials.env'));
    }
    return [...paths];
}

/**
 * True when `path` is a credentials file: the same path as one of the
 * locations above, a symlink to it, or a hard link to it. Commands that read a
 * file the user names and send its contents somewhere (a `-file` flag, an
 * attachment, an upload) use this to refuse it, so that af cannot be used to
 * post its own credentials.
 */
export function isCredentialsFile(path: string): boolean {
    return credentialsFileLocations().some(target => isSameFile(path, target));
}

function isSameFile(path: string, target: string): boolean {
    if (resolve(path) === resolve(target)) return true;
    try {
        const a = statSync(path, { bigint: true });
        const b = statSync(target, { bigint: true });
        // Some filesystems report no inode number; 0 identifies nothing.
        if (a.ino !== 0n && a.dev === b.dev && a.ino === b.ino) return true;
    } catch {
        // One of the two does not exist or cannot be examined.
    }
    try {
        return realpathSync(path) === realpathSync(target);
    } catch {
        return false;
    }
}

/** Throws when `path` is the credentials file (see isCredentialsFile). */
export function assertNotCredentialsFile(path: string): void {
    if (isCredentialsFile(path)) {
        throw new CredentialsFileError(
            `Refusing to read ${path}: it is the af credentials file, and its contents would be sent to the service.`,
        );
    }
}

export interface ResolveOptions {
    /** Environment to read instead of `process.env` (for tests). */
    env?: NodeJS.ProcessEnv;
}

/**
 * Resolve one service's credentials. Each variable name is read from the
 * environment, or else from the credentials file; a key's preferred name is
 * tried in both before its fallback names are. Throws CredentialsFileError when
 * the credentials file exists but is unsafe.
 */
export function resolveCredentials(
    service: ServiceName,
    options: ResolveOptions = {},
): ResolvedCredentials {
    const env = options.env ?? process.env;
    const file = loadCredentialsFile();

    const values: Record<string, string | undefined> = {};
    const from: Record<string, string | undefined> = {};
    const sources: Record<string, CredentialSource | undefined> = {};

    for (const [key, names] of Object.entries(SERVICES[service].keys)) {
        for (const name of names) {
            const fromEnv = env[name];
            const value = fromEnv || file?.values.get(name);
            if (value) {
                values[key] = value;
                from[key] = name;
                sources[key] = fromEnv ? 'env' : 'file';
                break;
            }
        }
    }
    return { service, values, from, sources };
}

/**
 * One value of a service, or undefined when it is unset or the credentials
 * file cannot be used. For display only (links in output), never for auth.
 */
export function peekCredential(service: ServiceName, key: string): string | undefined {
    try {
        return resolveCredentials(service).values[key];
    } catch {
        return undefined;
    }
}

/**
 * The sentence a "not set" error adds: where a value can be put, and why the
 * credentials file was not read when it could not be opened.
 */
export function missingCredentialHint(): string {
    const { path } = credentialsFilePath();
    const hint =
        'Set it in the environment, in a .env file in your project directory, ' +
        `or in ${path} (chmod 600).`;
    let unreadable: string | undefined;
    try {
        unreadable = credentialsFileUnreadable();
    } catch {
        // An unsafe file is reported by resolveCredentials, not here.
    }
    return unreadable ? `${hint}\nThat file was not read: ${unreadable}` : hint;
}
