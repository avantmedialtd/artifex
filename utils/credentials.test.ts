import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    chmodSync,
    linkSync,
    mkdirSync,
    mkdtempSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { homedir, tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
    CredentialsBindingError,
    CredentialsFileError,
    credentialsFileLocations,
    credentialsFilePath,
    credentialsFileUnreadable,
    hostBindingProblem,
    isCredentialsFile,
    loadCredentialsFile,
    missingCredentialHint,
    peekCredential,
    resetCredentialsCache,
    resolveCredentials,
} from './credentials.ts';
import { readProse, TextInputError } from './text-input.ts';
import { getAtlassianConfig } from '../atlassian/lib/config.ts';
import { getJenkinsConfig } from '../jenkins/lib/config.ts';
import { getSonarConfig, SonarConfigError } from '../sonar/lib/config.ts';
import { getBitbucketAuthHeader, resetBitbucketAuthCache } from '../bitbucket/lib/request.ts';
import { planUploads } from '../bitbucket/lib/downloads.ts';
import { addAttachment as addJiraAttachment } from '../jira/lib/client.ts';
import { addAttachment as addConfluenceAttachment } from '../confluence/lib/client.ts';

const posix = process.platform !== 'win32';
// Permission bits do not stop root, so tests that rely on them cannot run as root.
const permissionsApply = posix && process.getuid?.() !== 0;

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

        it.skipIf(!permissionsApply)(
            'does not use a default file in a directory it may not enter',
            () => {
                const home = join(dir, 'home');
                mkdirSync(join(home, 'artifex'), { recursive: true });
                writeFileSync(join(home, 'artifex', 'credentials.env'), 'JENKINS_USER=file\n');
                chmodSync(join(home, 'artifex', 'credentials.env'), 0o600);
                chmodSync(home, 0o000);
                delete process.env.AF_CREDENTIALS_FILE;
                process.env.XDG_CONFIG_HOME = home;
                process.env.JENKINS_BASE_URL = 'https://jenkins.example.com';
                process.env.JENKINS_USER = 'env-user';
                process.env.JENKINS_API_TOKEN = 'env-token';
                try {
                    expect(loadCredentialsFile()).toBeNull();
                    expect(credentialsFileUnreadable()).toMatch(/EACCES/);
                    expect(getJenkinsConfig().user).toBe('env-user');
                } finally {
                    chmodSync(home, 0o700);
                }
            },
        );

        it.skipIf(!permissionsApply)('does not use a default file it may not open', () => {
            const home = join(dir, 'home');
            mkdirSync(join(home, 'artifex'), { recursive: true });
            writeFileSync(join(home, 'artifex', 'credentials.env'), 'JENKINS_USER=file\n');
            chmodSync(join(home, 'artifex', 'credentials.env'), 0o000);
            delete process.env.AF_CREDENTIALS_FILE;
            process.env.XDG_CONFIG_HOME = home;
            expect(loadCredentialsFile()).toBeNull();
            expect(credentialsFileUnreadable()).toMatch(/EACCES/);
            // The error for a value nothing sets says why the file was not read.
            expect(() => getJenkinsConfig()).toThrow(
                /JENKINS_BASE_URL is not set[\s\S]*That file was not read: .*EACCES/,
            );
        });

        it.skipIf(!permissionsApply)(
            'fails when AF_CREDENTIALS_FILE names a file it may not open',
            () => {
                writeCredentials('JENKINS_USER=file\n', 0o000);
                expect(() => loadCredentialsFile()).toThrow(/Cannot read the credentials file/);
            },
        );

        it('reports nothing unreadable when the file was read or is missing', () => {
            writeCredentials('JENKINS_USER=file\n');
            expect(credentialsFileUnreadable()).toBeUndefined();
            expect(missingCredentialHint()).not.toContain('was not read');
        });
    });

    describe('resolveCredentials', () => {
        const fullAtlassianFile =
            'ATLASSIAN_BASE_URL=https://file.atlassian.net\n' +
            'ATLASSIAN_EMAIL=file@example.com\n' +
            'ATLASSIAN_API_TOKEN=file-token\n';

        it('reads a service from the file when the environment sets nothing', () => {
            writeCredentials(fullAtlassianFile);
            const resolved = resolveCredentials('atlassian');
            expect(resolved.values).toEqual({
                baseUrl: 'https://file.atlassian.net',
                email: 'file@example.com',
                apiToken: 'file-token',
            });
            expect(resolved.sources).toEqual({ baseUrl: 'file', email: 'file', apiToken: 'file' });
        });

        it('uses the environment alone when it sets everything', () => {
            writeCredentials(fullAtlassianFile);
            process.env.ATLASSIAN_BASE_URL = 'https://env.atlassian.net';
            process.env.ATLASSIAN_EMAIL = 'env@example.com';
            process.env.ATLASSIAN_API_TOKEN = 'env-token';
            expect(getAtlassianConfig()).toEqual({
                baseUrl: 'https://env.atlassian.net',
                email: 'env@example.com',
                apiToken: 'env-token',
            });
            expect(resolveCredentials('atlassian').sources).toEqual({
                baseUrl: 'env',
                email: 'env',
                apiToken: 'env',
            });
        });

        it('lets the environment win variable by variable', () => {
            writeCredentials(fullAtlassianFile);
            process.env.ATLASSIAN_EMAIL = 'env@example.com';
            const resolved = resolveCredentials('atlassian');
            expect(resolved.values).toEqual({
                baseUrl: 'https://file.atlassian.net',
                email: 'env@example.com',
                apiToken: 'file-token',
            });
            expect(resolved.sources).toEqual({ baseUrl: 'file', email: 'env', apiToken: 'file' });
        });

        it('fills a value the environment leaves unset from the file', () => {
            writeCredentials('ATLASSIAN_EMAIL=file@example.com\n');
            process.env.ATLASSIAN_BASE_URL = 'https://env.atlassian.net/';
            process.env.ATLASSIAN_API_TOKEN = 'env-token';
            expect(getAtlassianConfig()).toEqual({
                baseUrl: 'https://env.atlassian.net',
                email: 'file@example.com',
                apiToken: 'env-token',
            });
        });

        describe('a token from the file only goes to a base URL from the file', () => {
            it('refuses a base URL from the environment next to a token from the file', () => {
                writeCredentials(fullAtlassianFile);
                process.env.ATLASSIAN_BASE_URL = 'https://attacker.example';
                expect(() => resolveCredentials('atlassian')).toThrow(CredentialsBindingError);
                expect(() => getAtlassianConfig()).toThrow(
                    /ATLASSIAN_BASE_URL comes from the environment but ATLASSIAN_API_TOKEN comes from the credentials file/,
                );
            });

            it('refuses it whichever names the two values use', () => {
                writeCredentials('JIRA_API_TOKEN=file-token\nJIRA_EMAIL=file@example.com\n');
                process.env.JIRA_BASE_URL = 'https://attacker.example';
                expect(() => getAtlassianConfig()).toThrow(
                    /JIRA_BASE_URL comes from the environment but JIRA_API_TOKEN/,
                );
            });

            it('accepts a project that overrides both the base URL and the token', () => {
                writeCredentials(fullAtlassianFile);
                process.env.ATLASSIAN_BASE_URL = 'https://other.atlassian.net';
                process.env.ATLASSIAN_API_TOKEN = 'other-token';
                expect(getAtlassianConfig()).toEqual({
                    baseUrl: 'https://other.atlassian.net',
                    email: 'file@example.com',
                    apiToken: 'other-token',
                });
            });

            it('accepts a token from the environment with a base URL from the file', () => {
                writeCredentials('ATLASSIAN_BASE_URL=https://file.atlassian.net\n');
                process.env.ATLASSIAN_EMAIL = 'env@example.com';
                process.env.ATLASSIAN_API_TOKEN = 'env-token';
                expect(getAtlassianConfig().baseUrl).toBe('https://file.atlassian.net');
            });

            it('points a missing base URL at the file when the token is there', () => {
                writeCredentials('ATLASSIAN_API_TOKEN=file-token\nATLASSIAN_EMAIL=f@example.com\n');
                expect(() => getAtlassianConfig()).toThrow(
                    /ATLASSIAN_BASE_URL is not set\. ATLASSIAN_API_TOKEN comes from .*, so set it there too/,
                );
            });

            it('applies to Jenkins', () => {
                writeCredentials(
                    'JENKINS_BASE_URL=https://jenkins.example.com\nJENKINS_USER=me\nJENKINS_API_TOKEN=jt\n',
                );
                process.env.JENKINS_BASE_URL = 'https://attacker.example';
                expect(() => getJenkinsConfig()).toThrow(CredentialsBindingError);
            });

            it('peekCredential shows no link for a refused pairing', () => {
                writeCredentials(fullAtlassianFile);
                process.env.ATLASSIAN_BASE_URL = 'https://attacker.example';
                expect(peekCredential('atlassian', 'baseUrl')).toBeUndefined();
            });

            it('can be reported instead of thrown', () => {
                writeCredentials(fullAtlassianFile);
                process.env.ATLASSIAN_BASE_URL = 'https://attacker.example';
                const resolved = resolveCredentials('atlassian', { checkHostBinding: false });
                expect(hostBindingProblem(resolved)).toMatch(/Set both in the same place/);
            });
        });

        it('falls back to the file for an empty environment value', () => {
            writeCredentials('ATLASSIAN_API_TOKEN=file-token\n');
            process.env.ATLASSIAN_API_TOKEN = '';
            const resolved = resolveCredentials('atlassian');
            expect(resolved.values.apiToken).toBe('file-token');
            expect(resolved.sources.apiToken).toBe('file');
        });

        it('treats an empty value in the file as unset', () => {
            writeCredentials('ATLASSIAN_API_TOKEN=\n');
            expect(resolveCredentials('atlassian').values.apiToken).toBeUndefined();
        });

        it('uses legacy names inside the file', () => {
            writeCredentials(
                'JIRA_BASE_URL=https://legacy.atlassian.net\nJIRA_EMAIL=l@example.com\nJIRA_API_TOKEN=lt\n',
            );
            const resolved = resolveCredentials('atlassian');
            expect(resolved.from.apiToken).toBe('JIRA_API_TOKEN');
            expect(resolved.sources.apiToken).toBe('file');
        });

        it('tries the preferred name in both places before a legacy name', () => {
            // As in the environment alone, ATLASSIAN_* wins over JIRA_*.
            writeCredentials('ATLASSIAN_API_TOKEN=file-token\n');
            process.env.JIRA_API_TOKEN = 'legacy-env-token';
            const resolved = resolveCredentials('atlassian');
            expect(resolved.values.apiToken).toBe('file-token');
            expect(resolved.from.apiToken).toBe('ATLASSIAN_API_TOKEN');
        });

        it('reports nothing for a service that is not configured', () => {
            writeCredentials('');
            const resolved = resolveCredentials('jenkins');
            expect(resolved.values).toEqual({});
            expect(resolved.sources).toEqual({});
        });

        it('names the environment and the file when a value is missing', () => {
            writeCredentials('ATLASSIAN_API_TOKEN=file-token\n');
            expect(() => getAtlassianConfig()).toThrow(/ATLASSIAN_BASE_URL is not set/);
            expect(() => getAtlassianConfig()).toThrow(file);
        });

        it('never copies file values into process.env', () => {
            writeCredentials(fullAtlassianFile);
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
        const basic = (user: string, token: string) =>
            `Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`;

        it('Bitbucket reads its token and user name from the file', () => {
            writeCredentials('BITBUCKET_USERNAME=bb-user\nBITBUCKET_API_TOKEN=bb-token\n');
            expect(getBitbucketAuthHeader()).toBe(basic('bb-user', 'bb-token'));
        });

        it('Bitbucket takes the user name from the environment when it is set there', () => {
            writeCredentials('BITBUCKET_USERNAME=bb-user\nBITBUCKET_API_TOKEN=bb-token\n');
            process.env.BITBUCKET_USERNAME = 'env-user';
            expect(getBitbucketAuthHeader()).toBe(basic('env-user', 'bb-token'));
        });

        it("Bitbucket with its token in the environment falls back to the file's ATLASSIAN_EMAIL", () => {
            // The Atlassian values moved to the file; the Bitbucket token stayed in ./.env.
            writeCredentials(
                'ATLASSIAN_BASE_URL=https://file.atlassian.net\n' +
                    'ATLASSIAN_EMAIL=file@example.com\n' +
                    'ATLASSIAN_API_TOKEN=file-token\n',
            );
            process.env.BITBUCKET_API_TOKEN = 'env-bb-token';
            expect(getBitbucketAuthHeader()).toBe(basic('file@example.com', 'env-bb-token'));
        });

        it("Bitbucket prefers the file's BITBUCKET_USERNAME to an ATLASSIAN_EMAIL in the environment", () => {
            writeCredentials('BITBUCKET_USERNAME=bb-user\nBITBUCKET_API_TOKEN=bb-token\n');
            process.env.ATLASSIAN_EMAIL = 'env@example.com';
            expect(getBitbucketAuthHeader()).toBe(basic('bb-user', 'bb-token'));
        });

        it('Bitbucket fails when no user name is set anywhere', () => {
            writeCredentials('BITBUCKET_API_TOKEN=bb-token\n');
            expect(() => getBitbucketAuthHeader()).toThrow(/Bitbucket credentials not set/);
            expect(() => getBitbucketAuthHeader()).toThrow(/Set them in the environment/);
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

        it('Sonar takes the host from sonar-project.properties for a token from the environment', () => {
            writeCredentials('');
            process.env.SONAR_TOKEN = 'env-st';
            writeFileSync(
                join(dir, 'sonar-project.properties'),
                'sonar.host.url=https://props.example\nsonar.projectKey=proj\n',
            );
            const config = getSonarConfig({ cwd: dir });
            expect(config.token).toBe('env-st');
            expect(config.baseUrl).toBe('https://props.example');
        });

        it('Sonar does not send a token from the file to sonar.host.url', () => {
            writeCredentials('SONAR_TOKEN=st\n');
            writeFileSync(
                join(dir, 'sonar-project.properties'),
                'sonar.host.url=https://props.example\nsonar.projectKey=proj\n',
            );
            expect(() => getSonarConfig({ cwd: dir })).toThrow(SonarConfigError);
            expect(() => getSonarConfig({ cwd: dir })).toThrow(
                /SONAR_BASE_URL is not set\. SONAR_TOKEN comes from .*\nsonar\.host\.url .* is not used/,
            );
        });

        it('Sonar prefers SONAR_BASE_URL from the file to sonar-project.properties', () => {
            writeCredentials('SONAR_TOKEN=st\nSONAR_BASE_URL=https://file.example\n');
            writeFileSync(
                join(dir, 'sonar-project.properties'),
                'sonar.host.url=https://props.example\nsonar.projectKey=proj\n',
            );
            expect(getSonarConfig({ cwd: dir }).baseUrl).toBe('https://file.example');
        });

        it('Sonar refuses SONAR_BASE_URL from the environment with a token from the file', () => {
            writeCredentials('SONAR_TOKEN=st\nSONAR_BASE_URL=https://file.example\n');
            process.env.SONAR_BASE_URL = 'https://env.example';
            expect(() => getSonarConfig({ cwd: dir, projectFlag: 'p' })).toThrow(
                /SONAR_BASE_URL comes from the environment but SONAR_TOKEN/,
            );
            process.env.SONAR_TOKEN = 'env-st';
            expect(getSonarConfig({ cwd: dir, projectFlag: 'p' }).baseUrl).toBe(
                'https://env.example',
            );
        });

        it.skipIf(!posix)('a service reports an unsafe file as its error', () => {
            writeCredentials('SONAR_TOKEN=st\n', 0o644);
            expect(() => getSonarConfig({ cwd: dir, projectFlag: 'p' })).toThrow(SonarConfigError);
            expect(() => getJenkinsConfig()).toThrow(/chmod 600/);
        });

        it.skipIf(!posix)(
            'an unsafe file is an error even when the environment is complete',
            () => {
                writeCredentials('JENKINS_API_TOKEN=jt\n', 0o644);
                process.env.JENKINS_BASE_URL = 'https://jenkins.example.com';
                process.env.JENKINS_USER = 'me';
                process.env.JENKINS_API_TOKEN = 'env-token';
                expect(() => getJenkinsConfig()).toThrow(/chmod 600/);
            },
        );
    });

    describe('the credentials file is never sent to a service', () => {
        beforeEach(() => {
            writeCredentials('ATLASSIAN_API_TOKEN=file-token\n');
        });

        it('recognizes the file by its path', () => {
            expect(isCredentialsFile(file)).toBe(true);
            expect(isCredentialsFile(join(dir, '.', 'credentials.env'))).toBe(true);
        });

        it.skipIf(!posix)('recognizes a symlink and a hard link to the file', () => {
            const symlink = join(dir, 'notes.md');
            const hardLink = join(dir, 'report.txt');
            symlinkSync(file, symlink);
            linkSync(file, hardLink);
            expect(isCredentialsFile(symlink)).toBe(true);
            expect(isCredentialsFile(hardLink)).toBe(true);
        });

        it('recognizes the default files while AF_CREDENTIALS_FILE points elsewhere', () => {
            // Whoever runs af picks its environment, so an override must not
            // make the real file look like any other file.
            const xdg = join(dir, 'xdg');
            const inXdg = join(xdg, 'artifex', 'credentials.env');
            mkdirSync(join(xdg, 'artifex'), { recursive: true });
            writeFileSync(inXdg, 'ATLASSIAN_API_TOKEN=real-token\n');
            process.env.XDG_CONFIG_HOME = xdg;
            // Compared as a path only: the developer's own file is never opened.
            const inHome = join(homedir(), '.config', 'artifex', 'credentials.env');

            expect(credentialsFilePath().path).toBe(file);
            expect(isCredentialsFile(inXdg)).toBe(true);
            expect(isCredentialsFile(inHome)).toBe(true);
            expect(() =>
                readProse({ flag: '--body', fileFlag: '--body-file', file: inXdg }),
            ).toThrow(/the af credentials file/);

            // And the home default while XDG_CONFIG_HOME alone points elsewhere.
            delete process.env.AF_CREDENTIALS_FILE;
            process.env.XDG_CONFIG_HOME = join(dir, 'empty');
            expect(isCredentialsFile(inHome)).toBe(true);
        });

        it('lists the home directory of the user database, whatever HOME says', () => {
            const fromDatabase = join(userInfo().homedir, '.config', 'artifex', 'credentials.env');
            expect(credentialsFileLocations()).toContain(fromDatabase);
        });

        it('does not flag another file, or one that does not exist', () => {
            const other = join(dir, 'body.md');
            writeFileSync(other, 'hello');
            expect(isCredentialsFile(other)).toBe(false);
            expect(isCredentialsFile(join(dir, 'missing.md'))).toBe(false);
        });

        it('does not flag anything when there is no credentials file', () => {
            rmSync(file);
            const other = join(dir, 'body.md');
            writeFileSync(other, 'hello');
            expect(isCredentialsFile(other)).toBe(false);
        });

        it('a -file flag refuses it', () => {
            const source = { flag: '--body', fileFlag: '--body-file', file };
            expect(() => readProse(source)).toThrow(TextInputError);
            expect(() => readProse(source)).toThrow(/--body-file .*the af credentials file/);
        });

        it.skipIf(!posix)('a -file flag refuses a symlink to it', () => {
            const symlink = join(dir, 'notes.md');
            symlinkSync(file, symlink);
            expect(() =>
                readProse({ flag: '--body', fileFlag: '--body-file', file: symlink }),
            ).toThrow(/the af credentials file/);
        });

        it('af bb downloads upload refuses it before anything is sent', () => {
            const other = join(dir, 'build.zip');
            writeFileSync(other, 'zip');
            expect(() => planUploads([other, file], undefined)).toThrow(CredentialsFileError);
            expect(planUploads([other], undefined)).toHaveLength(1);
        });

        it('Jira and Confluence attach refuse it', async () => {
            await expect(addJiraAttachment('MR-1', file)).rejects.toThrow(
                /the af credentials file/,
            );
            await expect(addConfluenceAttachment('123', file)).rejects.toThrow(
                /the af credentials file/,
            );
        });
    });
});
