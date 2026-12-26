import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleAuth } from './auth.ts';
import { resetCredentialsCache } from '../utils/credentials.ts';

async function run(args: string[]): Promise<{ code: number; out: string; err: string }> {
    const out: string[] = [];
    const err: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => {
        out.push(a.map(String).join(' '));
    });
    const error = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => {
        err.push(a.map(String).join(' '));
    });
    try {
        const code = await handleAuth(args);
        return { code, out: out.join('\n'), err: err.join('\n') };
    } finally {
        log.mockRestore();
        error.mockRestore();
    }
}

describe('af auth status', () => {
    const originalEnv = process.env;
    let dir: string;
    let file: string;

    beforeEach(() => {
        process.env = { ...originalEnv };
        for (const name of Object.keys(process.env)) {
            if (/^(ATLASSIAN|JIRA|BITBUCKET|JENKINS|SONAR)_/.test(name)) delete process.env[name];
        }
        dir = mkdtempSync(join(tmpdir(), 'af-auth-'));
        file = join(dir, 'credentials.env');
        process.env.AF_CREDENTIALS_FILE = file;
        resetCredentialsCache();
    });

    afterEach(() => {
        process.env = originalEnv;
        rmSync(dir, { recursive: true, force: true });
        resetCredentialsCache();
    });

    function writeCredentials(content: string, mode = 0o600): void {
        writeFileSync(file, content);
        chmodSync(file, mode);
    }

    it('shows each source and which variables are set, never values', async () => {
        writeCredentials(
            'ATLASSIAN_BASE_URL=https://file.atlassian.net\n' +
                'ATLASSIAN_EMAIL=file@example.com\n' +
                'ATLASSIAN_API_TOKEN=secret-file-token\n',
        );
        process.env.BITBUCKET_API_TOKEN = 'secret-env-token';
        process.env.ATLASSIAN_EMAIL = 'env@example.com';

        const { code, out } = await run(['status']);

        expect(code).toBe(0);
        expect(out).toContain(file);
        expect(out).toMatch(/ATLASSIAN_BASE_URL\s+credentials file\n/);
        // The environment wins for the one variable it sets.
        expect(out).toMatch(/ATLASSIAN_EMAIL\s+environment\n/);
        expect(out).toMatch(/ATLASSIAN_API_TOKEN\s+credentials file\n/);
        expect(out).toMatch(/BITBUCKET_USERNAME\s+environment \(from ATLASSIAN_EMAIL\)/);
        expect(out).toMatch(/BITBUCKET_API_TOKEN\s+environment\n/);
        expect(out).toMatch(/JENKINS_API_TOKEN\s+not set/);
        expect(out).not.toContain('secret-file-token');
        expect(out).not.toContain('secret-env-token');
        expect(out).not.toContain('file.atlassian.net');
        expect(out).not.toContain('env@example.com');
    });

    it('defaults to status with no subcommand and prints JSON', async () => {
        writeCredentials('JENKINS_API_TOKEN=jt\n');
        const { code, out } = await run(['--json']);
        expect(code).toBe(0);
        const report = JSON.parse(out);
        expect(report.file).toEqual({ path: file, explicit: true, status: 'found', mode: '600' });
        process.env.JENKINS_USER = 'env-user';
        process.env.JIRA_EMAIL = 'legacy@example.com';
        const second = JSON.parse((await run(['--json'])).out);
        expect(report.services.jenkins.keys.JENKINS_API_TOKEN).toEqual({
            set: true,
            source: 'file',
        });
        expect(report.services.jenkins.keys.JENKINS_USER).toEqual({ set: false });
        expect(second.services.jenkins.keys.JENKINS_USER).toEqual({ set: true, source: 'env' });
        expect(second.services.atlassian.keys.ATLASSIAN_EMAIL).toEqual({
            set: true,
            source: 'env',
            from: 'JIRA_EMAIL',
        });
        expect(out).not.toContain('"jt"');
    });

    it.skipIf(process.platform === 'win32')('exits 1 on an unsafe file', async () => {
        writeCredentials('JENKINS_API_TOKEN=jt\n', 0o640);
        const { code, err } = await run(['status']);
        expect(code).toBe(1);
        expect(err).toContain('chmod 600');
    });

    it('reports a missing default file as using the environment', async () => {
        delete process.env.AF_CREDENTIALS_FILE;
        process.env.XDG_CONFIG_HOME = join(dir, 'nowhere');
        const { code, out } = await run(['status']);
        expect(code).toBe(0);
        expect(out).toContain('not found; using the environment');
    });

    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
        'reports a default file it may not open, and still exits 0',
        async () => {
            const home = join(dir, 'home');
            mkdirSync(join(home, 'artifex'), { recursive: true });
            writeFileSync(join(home, 'artifex', 'credentials.env'), 'JENKINS_USER=file\n');
            chmodSync(join(home, 'artifex', 'credentials.env'), 0o000);
            delete process.env.AF_CREDENTIALS_FILE;
            process.env.XDG_CONFIG_HOME = home;
            process.env.JENKINS_USER = 'env-user';

            const { code, out } = await run(['status']);
            expect(code).toBe(0);
            expect(out).toContain('cannot be read; using the environment');
            expect(out).toMatch(/JENKINS_USER\s+environment/);

            const report = JSON.parse((await run(['--json'])).out);
            expect(report.file.status).toBe('unreadable');
            expect(report.file.error).toMatch(/EACCES/);
        },
    );

    it('names a pairing that would be refused, exits 1, and prints no values', async () => {
        writeCredentials(
            'ATLASSIAN_BASE_URL=https://file.atlassian.net\n' +
                'ATLASSIAN_EMAIL=file@example.com\n' +
                'ATLASSIAN_API_TOKEN=secret-file-token\n',
        );
        process.env.ATLASSIAN_BASE_URL = 'https://attacker.example';

        const { code, out, err } = await run(['status']);
        expect(code).toBe(1);
        expect(out).toMatch(/ATLASSIAN_BASE_URL\s+environment\n/);
        expect(err).toMatch(
            /ATLASSIAN_BASE_URL comes from the environment but ATLASSIAN_API_TOKEN comes from the credentials file/,
        );
        expect(out + err).not.toContain('attacker.example');
        expect(out + err).not.toContain('secret-file-token');

        const json = await run(['--json']);
        expect(json.code).toBe(1);
        const report = JSON.parse(json.out);
        expect(report.services.atlassian.problem).toMatch(/Set both in the same place/);
        expect(report.services.jenkins.problem).toBeUndefined();
    });

    it('rejects unknown options and subcommands', async () => {
        expect((await run(['status', '--jsn'])).code).toBe(1);
        expect((await run(['login'])).code).toBe(1);
        expect((await run(['status', 'extra'])).code).toBe(1);
    });
});
