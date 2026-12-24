/**
 * Credential resolution for the service commands.
 *
 * Credentials come from one of two sources, chosen per service:
 *
 * 1. The per-user credentials file: `$AF_CREDENTIALS_FILE`, else
 *    `$XDG_CONFIG_HOME/artifex/credentials.env`, else
 *    `~/.config/artifex/credentials.env`. It uses the same `KEY=value` names as
 *    the environment. Its values are kept in this module and never copied into
 *    `process.env`, so child processes and anything that dumps the environment
 *    never see them.
 * 2. The environment (including a `.env` in the working directory), as before.
 *
 * A service is resolved as a whole: when the file holds the service's token,
 * every value of that service (base URL, user name) comes from the file and the
 * environment is ignored for it. A token from the file can therefore only be
 * sent to the site named next to it, never to a host set in the environment.
 *
 * Like ssh, the file is refused when other users can read or write it, or when
 * it is not owned by the current user.
 */

import { closeSync, constants, fstatSync, openSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { parseEnvContent } from './env.ts';

export type ServiceName = 'atlassian' | 'bitbucket' | 'jenkins' | 'sonar';

export type CredentialSource = 'file' | 'env' | 'none';

interface ServiceSpec {
    /** Name shown by `af auth status`. */
    label: string;
    /** Each value's variable names, the preferred one first, then fallbacks. */
    keys: Record<string, readonly string[]>;
    /** The key whose presence in the file makes the file the service's source. */
    tokenKey: string;
}

export const SERVICES: Record<ServiceName, ServiceSpec> = {
    atlassian: {
        label: 'Atlassian (Jira, Confluence)',
        keys: {
            baseUrl: ['ATLASSIAN_BASE_URL', 'JIRA_BASE_URL'],
            email: ['ATLASSIAN_EMAIL', 'JIRA_EMAIL'],
            apiToken: ['ATLASSIAN_API_TOKEN', 'JIRA_API_TOKEN'],
        },
        tokenKey: 'apiToken',
    },
    bitbucket: {
        label: 'Bitbucket Cloud',
        keys: {
            username: ['BITBUCKET_USERNAME', 'ATLASSIAN_EMAIL', 'JIRA_EMAIL'],
            apiToken: ['BITBUCKET_API_TOKEN', 'BITBUCKET_APP_PASSWORD'],
        },
        tokenKey: 'apiToken',
    },
    jenkins: {
        label: 'Jenkins',
        keys: {
            baseUrl: ['JENKINS_BASE_URL'],
            user: ['JENKINS_USER'],
            apiToken: ['JENKINS_API_TOKEN'],
        },
        tokenKey: 'apiToken',
    },
    sonar: {
        label: 'SonarQube',
        keys: {
            token: ['SONAR_TOKEN'],
            baseUrl: ['SONAR_BASE_URL'],
        },
        tokenKey: 'token',
    },
};

export const SERVICE_NAMES = Object.keys(SERVICES) as ServiceName[];

export interface ResolvedCredentials {
    service: ServiceName;
    source: CredentialSource;
    /** Values by key (`baseUrl`, `apiToken`, …); empty strings count as unset. */
    values: Record<string, string | undefined>;
    /** The variable name each value was read from, by key. */
    from: Record<string, string | undefined>;
    /** The credentials file path, when the source is the file. */
    filePath?: string;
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

// Keyed by path, so a test that points AF_CREDENTIALS_FILE elsewhere re-reads.
const fileCache = new Map<string, CredentialsFile | null>();

/** Forget the files read so far (used by tests). */
export function resetCredentialsCache(): void {
    fileCache.clear();
}

/**
 * Read the credentials file, or return null when there is none.
 * Throws CredentialsFileError when the file exists but is unsafe or unreadable,
 * or when AF_CREDENTIALS_FILE names a file that does not exist.
 */
export function loadCredentialsFile(): CredentialsFile | null {
    const { path, explicit } = credentialsFilePath();
    if (fileCache.has(path)) {
        return fileCache.get(path) ?? null;
    }
    const file = readCredentialsFile(path, explicit);
    fileCache.set(path, file);
    return file;
}

function readCredentialsFile(path: string, explicit: boolean): CredentialsFile | null {
    let fd: number;
    try {
        // O_NONBLOCK so that a FIFO at the path cannot hang the command.
        fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT' || code === 'ENOTDIR') {
            if (!explicit) return null;
            throw new CredentialsFileError(
                `AF_CREDENTIALS_FILE is set to ${path}, which does not exist.`,
            );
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
        return { path, mode, values: parseEnvContent(readFileSync(fd, 'utf-8')) };
    } finally {
        closeSync(fd);
    }
}

function lookup(
    spec: ServiceSpec,
    get: (name: string) => string | undefined,
): Pick<ResolvedCredentials, 'values' | 'from'> {
    const values: Record<string, string | undefined> = {};
    const from: Record<string, string | undefined> = {};
    for (const [key, names] of Object.entries(spec.keys)) {
        for (const name of names) {
            const value = get(name);
            if (value) {
                values[key] = value;
                from[key] = name;
                break;
            }
        }
    }
    return { values, from };
}

export interface ResolveOptions {
    /** Environment to read instead of `process.env` (for tests). */
    env?: NodeJS.ProcessEnv;
}

/**
 * Resolve one service's credentials. Throws CredentialsFileError when the
 * credentials file exists but cannot be used.
 */
export function resolveCredentials(
    service: ServiceName,
    options: ResolveOptions = {},
): ResolvedCredentials {
    const spec = SERVICES[service];
    const file = loadCredentialsFile();

    if (file) {
        const fromFile = lookup(spec, name => file.values.get(name));
        if (fromFile.values[spec.tokenKey]) {
            return { service, source: 'file', ...fromFile, filePath: file.path };
        }
    }

    const env = options.env ?? process.env;
    const fromEnv = lookup(spec, name => env[name]);
    const source = Object.keys(fromEnv.values).length > 0 ? 'env' : 'none';
    return { service, source, ...fromEnv };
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
 * The sentence a "not set" error adds: what the file holds when the service
 * came from it, or where to put the values otherwise.
 */
export function missingCredentialHint(resolved: ResolvedCredentials, name: string): string {
    if (resolved.source === 'file') {
        const token = resolved.from[SERVICES[resolved.service].tokenKey];
        return (
            `The credentials file ${resolved.filePath} sets ${token} but not ${name}. ` +
            "When the file holds a service's token, all of that service's values are read from " +
            'the file, and the environment is ignored for it.'
        );
    }
    return (
        `Set it in the environment, in a .env file in your project directory, ` +
        `or in ${credentialsFilePath().path} (chmod 600).`
    );
}
