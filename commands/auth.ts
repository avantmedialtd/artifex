/**
 * `af auth status` — where each service's credentials come from.
 *
 * Shows the credentials file in use and, per service, whether each variable
 * comes from the environment, from that file, or is not set. It never prints a
 * value. See utils/credentials.ts.
 */

import { checkStrictArgs, splitOptionToken } from '../utils/cli-args.ts';
import {
    CredentialsFileError,
    SERVICE_NAMES,
    SERVICES,
    credentialsFilePath,
    credentialsFileUnreadable,
    hostBindingProblem,
    loadCredentialsFile,
    resolveCredentials,
    type CredentialSource,
} from '../utils/credentials.ts';
import { error, header, section } from '../utils/output.ts';

export function showAuthHelp(): void {
    console.log(`af auth — show where credentials come from

USAGE:
  af auth status [--json]

Each variable is read from the environment (including ./.env), or else from
a per-user credentials file:
  $AF_CREDENTIALS_FILE, else $XDG_CONFIG_HOME/artifex/credentials.env,
  else ~/.config/artifex/credentials.env

A variable set in the environment wins over the same variable in the file,
except that a token from the file is only sent to a base URL from the file:
a base URL from the environment next to a token from the file is refused.
The file uses the same KEY=value names as the environment, must be owned by
you and readable by you only (chmod 600; not checked on Windows), and its
values never reach the environment of af or of the commands it runs.

af auth status lists, per service, where each variable comes from, and
names a pairing that would be refused. It never prints a value.`);
}

const SOURCE_LABEL: Record<CredentialSource, string> = {
    env: 'environment',
    file: 'credentials file',
};

interface KeyStatus {
    set: boolean;
    /** Where the value was read, when it is set. */
    source?: CredentialSource;
    /** The variable the value was read from, when it is a fallback name. */
    from?: string;
}

interface StatusReport {
    file: {
        path: string;
        explicit: boolean;
        /**
         * `unreadable`: the default file could not be opened, so only the
         * environment is used. `error`: the file is unsafe, or
         * AF_CREDENTIALS_FILE names one that cannot be read.
         */
        status: 'found' | 'missing' | 'unreadable' | 'error';
        mode?: string;
        error?: string;
    };
    services: Record<
        string,
        {
            label: string;
            keys: Record<string, KeyStatus>;
            /** Why the service's commands would refuse these credentials. */
            problem?: string;
        }
    >;
}

export async function handleAuth(args: string[]): Promise<number> {
    const [subcommand = 'status', ...rest] = args;

    if (subcommand === '--help' || subcommand === '-h' || subcommand === 'help') {
        showAuthHelp();
        return 0;
    }
    if (subcommand !== 'status' && !subcommand.startsWith('--')) {
        error(`Error: Unknown auth subcommand: ${subcommand}`);
        console.error("Run 'af auth --help' for usage.");
        return 1;
    }

    const optionArgs = subcommand === 'status' ? rest : args;
    const typedOptions: string[] = [];
    const positionals: string[] = [];
    for (const arg of optionArgs) {
        const option = splitOptionToken(arg);
        if (option) typedOptions.push(option.flag);
        else positionals.push(arg);
    }
    if (typedOptions.includes('--help')) {
        showAuthHelp();
        return 0;
    }
    try {
        checkStrictArgs(
            { command: 'af auth status', options: ['--json'], maxPositionals: 0 },
            typedOptions,
            positionals,
        );
    } catch (err) {
        error((err as Error).message);
        return 1;
    }

    const json = typedOptions.includes('--json');
    const report = buildReport();

    if (json) {
        console.log(JSON.stringify(report, null, 2));
    } else {
        printReport(report);
    }
    const refused = Object.values(report.services).some(service => service.problem);
    return report.file.status === 'error' || refused ? 1 : 0;
}

function buildReport(): StatusReport {
    const { path, explicit } = credentialsFilePath();
    const report: StatusReport = {
        file: { path, explicit, status: 'missing' },
        services: {},
    };

    try {
        const file = loadCredentialsFile();
        const unreadable = credentialsFileUnreadable();
        if (file) {
            report.file.status = 'found';
            // Windows has no meaningful permission bits, so no mode is shown there.
            if (process.platform !== 'win32') {
                report.file.mode = file.mode.toString(8).padStart(3, '0');
            }
        } else if (unreadable) {
            report.file.status = 'unreadable';
            report.file.error = unreadable;
        }
    } catch (err) {
        if (!(err instanceof CredentialsFileError)) throw err;
        report.file.status = 'error';
        report.file.error = err.message;
        // Every service would fail the same way, so nothing more to resolve.
        return report;
    }

    for (const service of SERVICE_NAMES) {
        const spec = SERVICES[service];
        const resolved = resolveCredentials(service, { checkHostBinding: false });
        const keys: Record<string, KeyStatus> = {};
        for (const [key, names] of Object.entries(spec.keys)) {
            const from = resolved.from[key];
            const source = resolved.sources[key];
            if (!from || !source) {
                keys[names[0]] = { set: false };
            } else if (from === names[0]) {
                keys[names[0]] = { set: true, source };
            } else {
                keys[names[0]] = { set: true, source, from };
            }
        }
        const problem = hostBindingProblem(resolved);
        report.services[service] = problem
            ? { label: spec.label, keys, problem }
            : { label: spec.label, keys };
    }
    return report;
}

function printReport(report: StatusReport): void {
    header('Credentials');

    const { file } = report;
    const origin = file.explicit ? ' (from AF_CREDENTIALS_FILE)' : '';
    if (file.status === 'found') {
        const mode = file.mode ? `, mode ${file.mode}` : '';
        console.log(`  File: ${file.path}${origin}${mode}`);
    } else if (file.status === 'missing') {
        console.log(`  File: ${file.path}${origin} (not found; using the environment)`);
    } else if (file.status === 'unreadable') {
        console.log(`  File: ${file.path}${origin} (cannot be read; using the environment)`);
        console.log(`        ${file.error}`);
    } else {
        console.log(`  File: ${file.path}${origin}`);
        error(file.error ?? 'The credentials file cannot be used.');
        return;
    }

    for (const service of Object.values(report.services)) {
        section(service.label);
        const width = Math.max(...Object.keys(service.keys).map(name => name.length));
        for (const [name, status] of Object.entries(service.keys)) {
            let state = 'not set';
            if (status.set && status.source) {
                state = SOURCE_LABEL[status.source];
                if (status.from) state += ` (from ${status.from})`;
            }
            console.log(`  ${name.padEnd(width)}  ${state}`);
        }
        if (service.problem) error(`  ${service.problem}`);
    }
}
