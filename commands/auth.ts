/**
 * `af auth status` — where each service's credentials come from.
 *
 * Shows the credentials file in use and, per service, whether its values come
 * from that file, from the environment, or nowhere, and which variables are
 * set. It never prints a value. See utils/credentials.ts.
 */

import { checkStrictArgs, splitOptionToken } from '../utils/cli-args.ts';
import {
    CredentialsFileError,
    SERVICE_NAMES,
    SERVICES,
    credentialsFilePath,
    loadCredentialsFile,
    resolveCredentials,
    type CredentialSource,
} from '../utils/credentials.ts';
import { error, header, section } from '../utils/output.ts';

export function showAuthHelp(): void {
    console.log(`af auth — show where credentials come from

USAGE:
  af auth status [--json]

Credentials are read from a per-user file, or else from the environment:
  $AF_CREDENTIALS_FILE, else $XDG_CONFIG_HOME/artifex/credentials.env,
  else ~/.config/artifex/credentials.env

The file uses the same KEY=value names as the environment, must be owned by
you and readable by you only (chmod 600; not checked on Windows), and its
values never reach the
environment of af or of the commands it runs. When it holds a service's
token, all of that service's values come from the file.

af auth status lists, per service, the source and which variables are set.
It never prints a value.`);
}

const SOURCE_LABEL: Record<CredentialSource, string> = {
    file: 'credentials file',
    env: 'environment',
    none: 'not configured',
};

interface KeyStatus {
    set: boolean;
    /** The variable the value was read from, when it is a fallback name. */
    from?: string;
}

interface StatusReport {
    file: {
        path: string;
        explicit: boolean;
        status: 'found' | 'missing' | 'error';
        mode?: string;
        error?: string;
    };
    services: Record<
        string,
        { label: string; source: CredentialSource; keys: Record<string, KeyStatus> }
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
    return report.file.status === 'error' ? 1 : 0;
}

function buildReport(): StatusReport {
    const { path, explicit } = credentialsFilePath();
    const report: StatusReport = {
        file: { path, explicit, status: 'missing' },
        services: {},
    };

    try {
        const file = loadCredentialsFile();
        if (file) {
            report.file.status = 'found';
            // Windows has no meaningful permission bits, so no mode is shown there.
            if (process.platform !== 'win32') {
                report.file.mode = file.mode.toString(8).padStart(3, '0');
            }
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
        const resolved = resolveCredentials(service);
        const keys: Record<string, KeyStatus> = {};
        for (const [key, names] of Object.entries(spec.keys)) {
            const from = resolved.from[key];
            keys[names[0]] = from && from !== names[0] ? { set: true, from } : { set: !!from };
        }
        report.services[service] = { label: spec.label, source: resolved.source, keys };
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
    } else {
        console.log(`  File: ${file.path}${origin}`);
        error(file.error ?? 'The credentials file cannot be used.');
        return;
    }

    for (const service of Object.values(report.services)) {
        section(`${service.label}: ${SOURCE_LABEL[service.source]}`);
        const width = Math.max(...Object.keys(service.keys).map(name => name.length));
        for (const [name, status] of Object.entries(service.keys)) {
            const state = status.set
                ? status.from
                    ? `set (from ${status.from})`
                    : 'set'
                : 'not set';
            console.log(`  ${name.padEnd(width)}  ${state}`);
        }
    }
}
