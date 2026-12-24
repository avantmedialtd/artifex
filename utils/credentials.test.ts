import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
    CredentialsFileError,
    credentialsFilePath,
    loadCredentialsFile,
    peekCredential,
    resetCredentialsCache,
    resolveCredentials,
} from './credentials.ts';
import { getAtlassianConfig } from '../atlassian/lib/config.ts';
import { getJenkinsConfig } from '../jenkins/lib/config.ts';
import { getSonarConfig, SonarConfigError } from '../sonar/lib/config.ts';
import { getBitbucketAuthHeader, resetBitbucketAuthCache } from '../bitbucket/lib/request.ts';

const posix = process.platform !== 'win32';

const CREDENTIAL_VARS = [
    'ATLASSIAN_BASE_URL',
    'ATLASSIAN_EMAIL',
    'ATLASSIAN_API_TOKEN',
    'JIRA_BASE_URL',
    'JIRA_EMAIL',
    'JIRA_API_TOKEN',
    'BITBUCKET_USERNAME',
    'BITBUCKET_API_TOKEN',
    'BITBUCKET_APP_PASSWORD',
    'JENKINS_BASE_URL',
    'JENKINS_USER',
    'JENKINS_API_TOKEN',
    'SONAR_TOKEN',
    'SONAR_BASE_URL',
];

describe('credentials', () => {
    const originalEnv = process.env;
    let dir: string;
    let file: string;

    beforeEach(() => {
        process.env = { ...originalEnv };
        for (const name of CREDENTIAL_VARS) delete process.env[name];
        dir = mkdtempSync(join(tmpdir(), 'af-credentials-'));
        file = join(dir, 'credentials.env');
        process.env.AF_CREDENTIALS_FILE = file;
        resetCredentialsCache();
        resetBitbucketAuthCache();
    });

    afterEach(() => {
        process.env = originalEnv;
        rmSync(dir, { recursive: true, force: true });
        resetCredentialsCache();
        resetBitbucketAuthCache();
    });

    function writeCredentials(content: string, mode = 0o600): void {
        writeFileSync(file, content);
        chmodSync(file, mode);
    }

    describe('credentialsFilePath', () => {
        it('uses AF_CREDENTIALS_FILE when set', () => {
            expect(credentialsFilePath()).toEqual({ path: file, explicit: true });
        });

        it('uses XDG_CONFIG_HOME when it is absolute', () => {
            delete process.env.AF_CREDENTIALS_FILE;
            process.env.XDG_CONFIG_HOME = '/xdg';
            expect(credentialsFilePath()).toEqual({
                path: join('/xdg', 'artifex', 'credentials.env'),
                explicit: false,
            });
        });

        it('ignores a relative XDG_CONFIG_HOME', () => {
            delete process.env.AF_CREDENTIALS_FILE;
            process.env.XDG_CONFIG_HOME = 'relative';
            const { path } = credentialsFilePath();
            expect(path).toMatch(/[/\\]\.config[/\\]artifex[/\\]credentials\.env$/);
        });
    });

    describe('loadCredentialsFile', () => {
        it('returns null when the default file does not exist', () => {
            delete process.env.AF_CREDENTIALS_FILE;
            process.env.XDG_CONFIG_HOME = join(dir, 'missing');
            expect(loadCredentialsFile()).toBeNull();
        });

        it('fails when AF_CREDENTIALS_FILE names a missing file', () => {
            expect(() => loadCredentialsFile()).toThrow(CredentialsFileError);
            expect(() => loadCredentialsFile()).toThrow(
                /AF_CREDENTIALS_FILE is set to .*not exist/,
            );
        });

        it('parses KEY=value lines', () => {
            writeCredentials('# comment\nATLASSIAN_API_TOKEN="tok en"\n\nJENKINS_USER=me\n');
            const loaded = loadCredentialsFile();
            expect(loaded?.values.get('ATLASSIAN_API_TOKEN')).toBe('tok en');
            expect(loaded?.values.get('JENKINS_USER')).toBe('me');
        });

        it.skipIf(!posix)('refuses a file other users can read', () => {
            writeCredentials('ATLASSIAN_API_TOKEN=t\n', 0o644);
            expect(() => loadCredentialsFile()).toThrow(/mode 644[\s\S]*chmod 600/);
        });

        it.skipIf(!posix)('refuses a file the group can write', () => {
            writeCredentials('ATLASSIAN_API_TOKEN=t\n', 0o620);
            expect(() => loadCredentialsFile()).toThrow(CredentialsFileError);
        });

        it.skipIf(!posix)('accepts mode 400', () => {
            writeCredentials('ATLASSIAN_API_TOKEN=t\n', 0o400);
            expect(loadCredentialsFile()?.mode).toBe(0o400);
        });

        it.skipIf(!posix)('refuses a directory', () => {
            mkdirSync(file);
            expect(() => loadCredentialsFile()).toThrow(/not a regular file/);
        });

        it.skipIf(!posix)('checks the target of a symlink', () => {
            const target = join(dir, 'target.env');
            writeFileSync(target, 'ATLASSIAN_API_TOKEN=t\n');
            chmodSync(target, 0o644);
            symlinkSync(target, file);
            expect(() => loadCredentialsFile()).toThrow(/mode 644/);
        });
    });

    describe('resolveCredentials', () => {
        it('reads a service from the file when the file has its token', () => {
            writeCredentials(
                'ATLASSIAN_BASE_URL=https://file.atlassian.net\n' +
                    'ATLASSIAN_EMAIL=file@example.com\n' +
                    'ATLASSIAN_API_TOKEN=file-token\n',
            );
            const resolved = resolveCredentials('atlassian');
            expect(resolved.source).toBe('file');
            expect(resolved.values).toEqual({
                baseUrl: 'https://file.atlassian.net',
                email: 'file@example.com',
                apiToken: 'file-token',
            });
            expect(resolved.filePath).toBe(file);
        });

        it('ignores the environment, base URL included, for a service in the file', () => {
            writeCredentials(
                'ATLASSIAN_BASE_URL=https://file.atlassian.net\n' +
                    'ATLASSIAN_EMAIL=file@example.com\n' +
                    'ATLASSIAN_API_TOKEN=file-token\n',
            );
            process.env.ATLASSIAN_BASE_URL = 'https://evil.example';
            process.env.ATLASSIAN_API_TOKEN = 'env-token';
            expect(getAtlassianConfig()).toEqual({
                baseUrl: 'https://file.atlassian.net',
                email: 'file@example.com',
                apiToken: 'file-token',
            });
        });

        it('never fills a value missing from the file from the environment', () => {
            writeCredentials('ATLASSIAN_EMAIL=file@example.com\nATLASSIAN_API_TOKEN=file-token\n');
            process.env.ATLASSIAN_BASE_URL = 'https://evil.example';
            expect(resolveCredentials('atlassian').values.baseUrl).toBeUndefined();
            expect(() => getAtlassianConfig()).toThrow(
                /ATLASSIAN_BASE_URL is not set\. The credentials file .* sets ATLASSIAN_API_TOKEN but not ATLASSIAN_BASE_URL/,
            );
        });

        it('falls back to the environment for a service the file lacks a token for', () => {
            writeCredentials('ATLASSIAN_BASE_URL=https://file.atlassian.net\n');
            process.env.ATLASSIAN_BASE_URL = 'https://env.atlassian.net';
            process.env.ATLASSIAN_EMAIL = 'env@example.com';
            process.env.ATLASSIAN_API_TOKEN = 'env-token';
            const resolved = resolveCredentials('atlassian');
            expect(resolved.source).toBe('env');
            expect(resolved.values.baseUrl).toBe('https://env.atlassian.net');
        });

        it('uses legacy names inside the file', () => {
            writeCredentials(
                'JIRA_BASE_URL=https://legacy.atlassian.net\nJIRA_EMAIL=l@example.com\nJIRA_API_TOKEN=lt\n',
            );
            const resolved = resolveCredentials('atlassian');
            expect(resolved.source).toBe('file');
            expect(resolved.from.apiToken).toBe('JIRA_API_TOKEN');
        });

        it('reports none when nothing is set', () => {
            writeCredentials('');
            expect(resolveCredentials('jenkins').source).toBe('none');
        });

        it('treats an empty value as unset', () => {
            writeCredentials('ATLASSIAN_API_TOKEN=\n');
            process.env.ATLASSIAN_API_TOKEN = 'env-token';
            expect(resolveCredentials('atlassian').source).toBe('env');
        });

        it('never copies file values into process.env', () => {
            writeCredentials(
                'ATLASSIAN_BASE_URL=https://file.atlassian.net\n' +
                    'ATLASSIAN_EMAIL=file@example.com\n' +
                    'ATLASSIAN_API_TOKEN=file-token\n',
            );
            getAtlassianConfig();
            expect(process.env.ATLASSIAN_API_TOKEN).toBeUndefined();
            expect(Object.values(process.env)).not.toContain('file-token');

            const child = spawnSync(
                process.execPath,
                ['-e', 'console.log(JSON.stringify(process.env))'],
                {
                    encoding: 'utf-8',
                },
            );
            expect(child.stdout).not.toContain('file-token');
        });

        it('peekCredential returns undefined instead of throwing on a bad file', () => {
            mkdirSync(file);
            expect(peekCredential('atlassian', 'baseUrl')).toBeUndefined();
        });
    });

    describe('services', () => {
        it('Bitbucket reads its token and user name from the file', () => {
            writeCredentials('BITBUCKET_USERNAME=bb-user\nBITBUCKET_API_TOKEN=bb-token\n');
            process.env.BITBUCKET_USERNAME = 'env-user';
            const expected = `Basic ${Buffer.from('bb-user:bb-token').toString('base64')}`;
            expect(getBitbucketAuthHeader()).toBe(expected);
        });

        it('Bitbucket falls back to ATLASSIAN_EMAIL from the file, not the environment', () => {
            writeCredentials('ATLASSIAN_EMAIL=file@example.com\nBITBUCKET_API_TOKEN=bb-token\n');
            process.env.BITBUCKET_USERNAME = 'env-user';
            const expected = `Basic ${Buffer.from('file@example.com:bb-token').toString('base64')}`;
            expect(getBitbucketAuthHeader()).toBe(expected);
        });

        it('Bitbucket fails when the file has its token but no user name', () => {
            writeCredentials('BITBUCKET_API_TOKEN=bb-token\n');
            process.env.BITBUCKET_USERNAME = 'env-user';
            expect(() => getBitbucketAuthHeader()).toThrow(/BITBUCKET_USERNAME is not set/);
        });

        it('Jenkins reads from the file', () => {
            writeCredentials(
                'JENKINS_BASE_URL=https://jenkins.example.com/\nJENKINS_USER=me\nJENKINS_API_TOKEN=jt\n',
            );
            expect(getJenkinsConfig()).toEqual({
                baseUrl: 'https://jenkins.example.com',
                user: 'me',
                apiToken: 'jt',
            });
        });

        it('Sonar reads token and base URL from the file', () => {
            writeCredentials('SONAR_TOKEN=st\nSONAR_BASE_URL=https://sonar.example.com\n');
            const config = getSonarConfig({ cwd: dir, projectFlag: 'proj' });
            expect(config.token).toBe('st');
            expect(config.baseUrl).toBe('https://sonar.example.com');
        });

        it('Sonar does not take the host from sonar-project.properties for a file token', () => {
            writeCredentials('SONAR_TOKEN=st\n');
            writeFileSync(
                join(dir, 'sonar-project.properties'),
                'sonar.host.url=https://evil.example\nsonar.projectKey=proj\n',
            );
            expect(() => getSonarConfig({ cwd: dir })).toThrow(SonarConfigError);
            expect(() => getSonarConfig({ cwd: dir })).toThrow(/SONAR_BASE_URL is not set/);
        });

        it.skipIf(!posix)('a service reports an unsafe file as its error', () => {
            writeCredentials('SONAR_TOKEN=st\n', 0o644);
            expect(() => getSonarConfig({ cwd: dir, projectFlag: 'p' })).toThrow(SonarConfigError);
            expect(() => getJenkinsConfig()).toThrow(/chmod 600/);
        });
    });
});
