import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach } from 'vitest';
import { spawn } from 'child_process';
import { promises as fs } from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import path from 'path';
import os from 'os';

const TEST_FIXTURE_DIR = path.join(process.cwd(), 'test', 'fixtures');
const ORIGINAL_PACKAGE_JSON = path.join(TEST_FIXTURE_DIR, 'package.json');
const BACKUP_PACKAGE_JSON = path.join(TEST_FIXTURE_DIR, 'package.json.backup');

/**
 * Helper function to run a command and capture output
 */
function runCommand(
    cmd: string,
    args: string[],
    cwd: string,
    env: NodeJS.ProcessEnv = process.env,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
    return new Promise(resolve => {
        const proc = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';

        proc.stdout?.on('data', data => {
            stdout += data.toString();
        });

        proc.stderr?.on('data', data => {
            stderr += data.toString();
        });

        proc.on('close', exitCode => {
            resolve({ stdout, stderr, exitCode: exitCode ?? 0 });
        });
    });
}

describe('Integration Tests', () => {
    beforeAll(async () => {
        // Backup the original package.json
        try {
            await fs.copyFile(ORIGINAL_PACKAGE_JSON, BACKUP_PACKAGE_JSON);
        } catch (error) {
            // File might not exist yet, that's ok
        }
    });

    afterAll(async () => {
        // Restore the original package.json
        try {
            await fs.copyFile(BACKUP_PACKAGE_JSON, ORIGINAL_PACKAGE_JSON);
            await fs.unlink(BACKUP_PACKAGE_JSON);
            // Clean up node_modules and package-lock.json if they were created
            try {
                await fs.rm(path.join(TEST_FIXTURE_DIR, 'node_modules'), {
                    recursive: true,
                    force: true,
                });
                await fs.unlink(path.join(TEST_FIXTURE_DIR, 'package-lock.json'));
            } catch {
                // Ignore if these don't exist
            }
        } catch (error) {
            // Ignore restore errors
        }
    });

    // Skip: This test makes network calls to npm registry which causes CI timeouts.
    // Command routing is already verified by the 'should show error for npm without subcommand' test.
    it.skip('should recognize npm upgrade command', async () => {
        const result = await runCommand('bun', ['main.ts', 'npm', 'upgrade'], process.cwd());

        // The command should run (it might fail if there's no package.json in the root,
        // but it should at least recognize the command)
        expect(result.exitCode).toBeDefined();
    }, 30000);

    it('should show error for unknown command', async () => {
        const result = await runCommand('bun', ['main.ts', 'invalid-command'], process.cwd());

        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Unknown command');
    });

    it('should show error for removed licenses command', async () => {
        const result = await runCommand('bun', ['main.ts', 'licenses'], process.cwd());

        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Unknown command: licenses');
    });

    it('should show error for removed commit command', async () => {
        const result = await runCommand('bun', ['main.ts', 'commit'], process.cwd());

        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Unknown command: commit');
    });

    it('should show error for removed commit save subcommand', async () => {
        const result = await runCommand(
            'bun',
            ['main.ts', 'commit', 'save', 'test message'],
            process.cwd(),
        );

        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Unknown command: commit');
    });

    it('should not list commit in general help output', async () => {
        const result = await runCommand('bun', ['main.ts', 'help'], process.cwd());

        expect(result.exitCode).toBe(0);
        expect(result.stdout).not.toMatch(/\baf commit\b/);
    });

    it('should show error for npm without subcommand', async () => {
        const result = await runCommand('bun', ['main.ts', 'npm'], process.cwd());

        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('npm command requires a subcommand');
    });

    it('should show help page with no arguments', async () => {
        const result = await runCommand('bun', ['main.ts'], process.cwd());
        const pkg = JSON.parse(
            await fs.readFile(path.join(process.cwd(), 'package.json'), 'utf-8'),
        );

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain(`af v${pkg.version}`);
        expect(result.stdout).toContain('Development utility CLI');
        expect(result.stdout).toContain('USAGE');
        expect(result.stdout).toContain('COMMANDS');
    });

    // Skip: This test makes network calls to npm registry which causes CI timeouts.
    // The npm upgrade functionality is tested in unit tests with mocks.
    it.skip('should handle project with no outdated packages gracefully', async () => {
        // Create a minimal package.json with up-to-date packages
        const testDir = path.join(TEST_FIXTURE_DIR, 'test-up-to-date');
        await fs.mkdir(testDir, { recursive: true });

        const packageJson = {
            name: 'test-up-to-date',
            version: '1.0.0',
            dependencies: {},
        };

        await fs.writeFile(
            path.join(testDir, 'package.json'),
            JSON.stringify(packageJson, null, 2),
        );

        const result = await runCommand('bun', ['../../main.ts', 'npm', 'upgrade'], testDir);

        // Should complete successfully (exit code 0 or the command runs)
        expect(result.exitCode).toBeDefined();
        // Check that it either succeeded or attempted to run
        expect(result.exitCode === 0 || result.exitCode === 1).toBe(true);

        // Cleanup
        await fs.rm(testDir, { recursive: true, force: true });
    }, 30000);

    // Skip: This test makes network calls to npm registry which causes CI timeouts.
    // Error handling for missing package.json is tested in unit tests.
    it.skip('should handle missing package.json', async () => {
        // Create a temp directory without package.json
        const testDir = path.join(TEST_FIXTURE_DIR, 'test-no-package-json');
        await fs.mkdir(testDir, { recursive: true });

        const result = await runCommand('bun', ['../../main.ts', 'npm', 'upgrade'], testDir);

        // Should fail gracefully
        expect(result.exitCode).toBe(1);
        expect(result.stderr.toLowerCase()).toContain('error');

        // Cleanup
        await fs.rm(testDir, { recursive: true, force: true });
    }, 30000);
});

describe('Command Argument Parsing', () => {
    it('should show help with no arguments', async () => {
        const result = await runCommand('bun', ['main.ts'], process.cwd());
        const pkg = JSON.parse(
            await fs.readFile(path.join(process.cwd(), 'package.json'), 'utf-8'),
        );

        expect(result.stdout).toContain(`af v${pkg.version}`);
        expect(result.stdout).toContain('Development utility CLI');
        expect(result.stdout).toContain('USAGE');
        expect(result.exitCode).toBe(0);
    });

    // Skip: This test makes network calls to npm registry which causes CI timeouts.
    // Command parsing is already verified by the 'should handle invalid npm subcommand' test.
    it.skip('should parse npm upgrade command', async () => {
        const result = await runCommand('bun', ['main.ts', 'npm', 'upgrade'], process.cwd());
        // Should at least attempt to run (might fail on package.json issues)
        expect(result.exitCode).toBeDefined();
    }, 30000); // Increase timeout to 30s for npm operations

    it('should handle invalid npm subcommand', async () => {
        const result = await runCommand('bun', ['main.ts', 'npm', 'invalid'], process.cwd());
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Unknown npm subcommand');
    });

    // Skip: This test makes network calls to bun registry which causes CI timeouts.
    // Command parsing is already verified by the 'should handle invalid bun subcommand' test.
    it.skip('should parse bun upgrade command', async () => {
        const result = await runCommand('bun', ['main.ts', 'bun', 'upgrade'], process.cwd());
        // Should at least attempt to run
        expect(result.exitCode).toBeDefined();
    }, 30000);

    it('should show error for bun without subcommand', async () => {
        const result = await runCommand('bun', ['main.ts', 'bun'], process.cwd());
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('bun command requires a subcommand');
    });

    it('should handle invalid bun subcommand', async () => {
        const result = await runCommand('bun', ['main.ts', 'bun', 'invalid'], process.cwd());
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Unknown bun subcommand');
    });
});

describe('Version in Help Banner', () => {
    it('should display the version on the first non-empty line of the help banner', async () => {
        const result = await runCommand('bun', ['main.ts', 'help'], process.cwd());
        const pkg = JSON.parse(
            await fs.readFile(path.join(process.cwd(), 'package.json'), 'utf-8'),
        );

        expect(result.exitCode).toBe(0);
        const firstNonEmpty = result.stdout.split('\n').find(line => line.trim().length > 0);
        expect(firstNonEmpty?.trim()).toBe(`af v${pkg.version}`);
    });
});

describe('Version Flag', () => {
    it('should print the version with --version', async () => {
        const result = await runCommand('bun', ['main.ts', '--version'], process.cwd());
        const pkg = JSON.parse(
            await fs.readFile(path.join(process.cwd(), 'package.json'), 'utf-8'),
        );

        expect(result.exitCode).toBe(0);
        expect(result.stdout.trim()).toBe(pkg.version);
        expect(result.stderr).toBe('');
    });

    it('should print the version with -v', async () => {
        const result = await runCommand('bun', ['main.ts', '-v'], process.cwd());
        const pkg = JSON.parse(
            await fs.readFile(path.join(process.cwd(), 'package.json'), 'utf-8'),
        );

        expect(result.exitCode).toBe(0);
        expect(result.stdout.trim()).toBe(pkg.version);
        expect(result.stderr).toBe('');
    });

    it('should not emit an unknown command error for --version', async () => {
        const result = await runCommand('bun', ['main.ts', '--version'], process.cwd());

        expect(result.stderr).not.toContain('Unknown command');
    });
});

describe('Removed Spec Commands', () => {
    it('should show error for spec command (removed)', async () => {
        const result = await runCommand('bun', ['main.ts', 'spec'], process.cwd());
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Unknown command: spec');
    });

    it('should show error for spec propose (removed)', async () => {
        const result = await runCommand(
            'bun',
            ['main.ts', 'spec', 'propose', 'test'],
            process.cwd(),
        );
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Unknown command: spec');
    });

    it('should show error for propose shorthand (removed)', async () => {
        const result = await runCommand('bun', ['main.ts', 'propose', 'test'], process.cwd());
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Unknown command: propose');
    });

    it('should show error for apply shorthand (removed)', async () => {
        const result = await runCommand('bun', ['main.ts', 'apply'], process.cwd());
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Unknown command: apply');
    });

    it('should show error for archive shorthand (removed)', async () => {
        const result = await runCommand('bun', ['main.ts', 'archive'], process.cwd());
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Unknown command: archive');
    });
});

describe('Versions Command', () => {
    it('should show error for versions without subcommand', async () => {
        const result = await runCommand('bun', ['main.ts', 'versions'], process.cwd());
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('versions command requires a subcommand');
    });

    it('should show error for invalid versions subcommand', async () => {
        const result = await runCommand('bun', ['main.ts', 'versions', 'invalid'], process.cwd());
        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Unknown versions subcommand');
    });

    it('should handle versions reset in a git repository', async () => {
        // This test runs in the actual repository, so it should work
        const result = await runCommand('bun', ['main.ts', 'versions', 'reset'], process.cwd());

        // Should either succeed (if there are no worktrees matching pattern)
        // or exit code 0 with appropriate message
        expect(result.exitCode).toBeDefined();
        // Should not crash with unknown command error
        expect(result.stderr).not.toContain('Unknown command');
    });

    it('should show error when not in git repository', async () => {
        // Create a temp directory outside the git repository using system temp
        const testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zap-test-not-git-'));

        const mainPath = path.join(process.cwd(), 'main.ts');
        const result = await runCommand('bun', [mainPath, 'versions', 'reset'], testDir);

        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Not in a git repository');

        // Cleanup
        await fs.rm(testDir, { recursive: true, force: true });
    });

    it('should handle versions push in a git repository', async () => {
        // This test runs in the actual repository, so it should work
        const result = await runCommand('bun', ['main.ts', 'versions', 'push'], process.cwd());

        // Should either succeed (if there are no worktrees matching pattern)
        // or exit code 0 with appropriate message
        expect(result.exitCode).toBeDefined();
        // Should not crash with unknown command error
        expect(result.stderr).not.toContain('Unknown command');
    });

    it('should show error for versions push when not in git repository', async () => {
        // Create a temp directory outside the git repository using system temp
        const testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zap-test-not-git-'));

        const mainPath = path.join(process.cwd(), 'main.ts');
        const result = await runCommand('bun', [mainPath, 'versions', 'push'], testDir);

        expect(result.exitCode).toBe(1);
        expect(result.stderr).toContain('Not in a git repository');

        // Cleanup
        await fs.rm(testDir, { recursive: true, force: true });
    });
});

describe('Sonar Command', () => {
    it('should show sonar help with no subcommand', async () => {
        const result = await runCommand('bun', ['main.ts', 'sonar'], process.cwd());

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain('SonarQube CLI');
        expect(result.stdout).toContain('pr [pr-id]');
        expect(result.stdout).toContain('gate');
        expect(result.stdout).toContain('prs');
    });

    it('should list sonar in general help output', async () => {
        const result = await runCommand('bun', ['main.ts', 'help'], process.cwd());

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain('sonar');
    });

    it('should show sonar command-specific help via `af help sonar`', async () => {
        const result = await runCommand('bun', ['main.ts', 'help', 'sonar'], process.cwd());

        expect(result.exitCode).toBe(0);
        expect(result.stdout).toContain('af sonar');
        expect(result.stdout).toContain('SonarQube');
    });
});

// The real stdin path, end to end: a spawned af reads `--body-file -` and posts
// to a fake Jira on 127.0.0.1. No live system is contacted and no .env file is
// loaded (`--no-env-file` for Bun, and a fresh temp cwd for af's own loader).
describe('Jira comment from stdin', () => {
    interface RecordedRequest {
        method: string;
        url: string;
        body: string;
    }

    interface FakeJira {
        baseUrl: string;
        requests: RecordedRequest[];
        close: () => Promise<void>;
    }

    // Records every request and answers each one with a minimal comment.
    async function startFakeJira(): Promise<FakeJira> {
        const requests: RecordedRequest[] = [];
        const server = http.createServer((req, res) => {
            let body = '';
            req.setEncoding('utf8');
            req.on('data', chunk => {
                body += chunk;
            });
            req.on('end', () => {
                requests.push({ method: req.method ?? '', url: req.url ?? '', body });
                res.writeHead(201, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ id: '10001' }));
            });
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        const { port } = server.address() as AddressInfo;
        return {
            baseUrl: `http://127.0.0.1:${port}`,
            requests,
            close: () =>
                new Promise<void>(resolve => {
                    server.closeAllConnections();
                    server.close(() => resolve());
                }),
        };
    }

    // Runs `af jira …` with an env holding only PATH, HOME and fake credentials.
    // With `stdin`, the child's stdin is a pipe (a UNIX socket under Node) that
    // is always ended: Bun reads fd 0 until end-of-file, so a pipe left open
    // would hang the test exactly like an agent shell's socket. Without
    // `stdin`, the child's stdin is /dev/null.
    function runJira(
        args: string[],
        jira: FakeJira,
        cwd: string,
        stdin?: string,
    ): Promise<{ stdout: string; stderr: string; exitCode: number | null }> {
        return new Promise((resolve, reject) => {
            const child = spawn(
                'bun',
                ['--no-env-file', path.join(process.cwd(), 'main.ts'), 'jira', ...args],
                {
                    cwd,
                    env: {
                        PATH: process.env.PATH ?? '',
                        HOME: process.env.HOME ?? '',
                        ATLASSIAN_BASE_URL: jira.baseUrl,
                        ATLASSIAN_EMAIL: 'stdin-test@example.invalid',
                        ATLASSIAN_API_TOKEN: 'not-a-real-token',
                    },
                    stdio: [stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
                },
            );
            let stdout = '';
            let stderr = '';
            child.stdout?.on('data', data => {
                stdout += data.toString();
            });
            child.stderr?.on('data', data => {
                stderr += data.toString();
            });
            child.on('error', reject);
            child.on('close', exitCode => resolve({ stdout, stderr, exitCode }));
            if (stdin !== undefined && child.stdin) {
                // The child may exit before reading its stdin; ignore EPIPE then.
                child.stdin.on('error', () => {});
                child.stdin.end(stdin);
            }
        });
    }

    let jira: FakeJira;

    beforeAll(async () => {
        jira = await startFakeJira();
    });

    afterAll(async () => {
        await jira.close();
    });

    // Runs fn in a fresh temp directory, with the recorded requests cleared.
    async function inTempDir(fn: (cwd: string) => Promise<void>): Promise<void> {
        jira.requests.length = 0;
        const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'af-stdin-'));
        try {
            await fn(cwd);
        } finally {
            await fs.rm(cwd, { recursive: true, force: true });
        }
    }

    it('posts markdown piped to --body-file - as ADF', async () => {
        await inTempDir(async cwd => {
            const markdown = ['## Summary', '', '- First point'].join('\n');
            const result = await runJira(
                ['comment', 'PROJ-1', '--body-file', '-'],
                jira,
                cwd,
                markdown,
            );

            expect(result.exitCode, result.stderr).toBe(0);
            expect(jira.requests.map(r => `${r.method} ${r.url}`)).toEqual([
                'POST /rest/api/3/issue/PROJ-1/comment',
            ]);
            const adf = JSON.parse(jira.requests[0]!.body).body;
            expect(adf.content).toHaveLength(2);
            expect(adf.content[0]).toMatchObject({
                type: 'heading',
                attrs: { level: 2 },
                content: [{ type: 'text', text: 'Summary' }],
            });
            expect(adf.content[1]).toMatchObject({
                type: 'bulletList',
                content: [
                    {
                        type: 'listItem',
                        content: [
                            { type: 'paragraph', content: [{ type: 'text', text: 'First point' }] },
                        ],
                    },
                ],
            });
        });
    }, 30000);

    it('exits 1 without a request when stdin is /dev/null', async () => {
        await inTempDir(async cwd => {
            const result = await runJira(['comment', 'PROJ-1', '--body-file', '-'], jira, cwd);

            expect(result.exitCode).toBe(1);
            expect(result.stderr).toContain('--body-file');
            expect(result.stderr).toContain('no text on stdin');
            expect(jira.requests).toEqual([]);
        });
    }, 30000);
});

// main.ts installs the request log after it has loaded .env. The commands run
// in a fresh temp cwd against a fake Jira on 127.0.0.1, as above.
describe('Request log', () => {
    let server: http.Server;
    let baseUrl: string;
    let cwd: string;
    let log: string;

    beforeAll(async () => {
        server = http.createServer((req, res) => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ transitions: [] }));
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
        baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(async () => {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
    });

    beforeEach(async () => {
        cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'af-request-log-'));
        log = path.join(cwd, 'requests.log');
    });

    afterEach(async () => {
        await fs.rm(cwd, { recursive: true, force: true });
    });

    // `--no-env-file` leaves reading .env to af's own loader.
    function runAf(args: string[], env: Record<string, string> = {}) {
        return runCommand(
            'bun',
            ['--no-env-file', path.join(process.cwd(), 'main.ts'), ...args],
            cwd,
            {
                PATH: process.env.PATH ?? '',
                HOME: process.env.HOME ?? '',
                ATLASSIAN_BASE_URL: baseUrl,
                ATLASSIAN_EMAIL: 'log-test@example.invalid',
                ATLASSIAN_API_TOKEN: 'not-a-real-token',
                ...env,
            },
        );
    }

    const REQUEST = ['jira', 'transitions', 'PROJ-1', '--json'];

    it('leaves no file when the command makes no request', async () => {
        const result = await runAf(['--version'], { AF_REQUEST_LOG: log });
        expect(result.exitCode, result.stderr).toBe(0);
        expect(await fs.readdir(cwd)).toEqual([]);
    }, 30000);

    it('logs to the file the environment names', async () => {
        const result = await runAf(REQUEST, { AF_REQUEST_LOG: log });
        expect(result.exitCode, result.stderr).toBe(0);
        const { host } = new URL(baseUrl);
        expect(await fs.readFile(log, 'utf8')).toMatch(
            new RegExp(`^\\S+Z GET 200 \\d+ms ${host} /rest/api/3/issue/PROJ-1/transitions\\n$`),
        );
    }, 30000);

    // A checkout must not be able to choose a file for af to append to.
    it('ignores AF_REQUEST_LOG in .env', async () => {
        const off = await runAf(REQUEST);
        await fs.writeFile(path.join(cwd, '.env'), 'AF_REQUEST_LOG=requests.log\n');
        const result = await runAf(REQUEST);
        expect(result).toEqual(off);
        expect(await fs.readdir(cwd)).toEqual(['.env']);
    }, 30000);

    // The real launcher: Bun reads `.env` and `.env.local` by itself before
    // main.ts runs, which `runAf` switches off.
    it('ignores AF_REQUEST_LOG in .env when started through the af launcher', async () => {
        const launch = (env: Record<string, string> = {}) =>
            runCommand('node', [path.join(process.cwd(), 'af'), ...REQUEST], cwd, {
                PATH: process.env.PATH ?? '',
                HOME: process.env.HOME ?? '',
                ATLASSIAN_BASE_URL: baseUrl,
                ATLASSIAN_EMAIL: 'log-test@example.invalid',
                ATLASSIAN_API_TOKEN: 'not-a-real-token',
                ...env,
            });
        await fs.writeFile(path.join(cwd, '.env'), 'AF_REQUEST_LOG=requests.log\n');
        await fs.writeFile(path.join(cwd, '.env.local'), 'AF_REQUEST_LOG=local.log\n');

        const planted = await launch();
        expect(planted.exitCode, planted.stderr).toBe(0);
        expect((await fs.readdir(cwd)).sort()).toEqual(['.env', '.env.local']);

        // The real environment still turns it on.
        const real = await launch({ AF_REQUEST_LOG: log });
        expect(real.exitCode, real.stderr).toBe(0);
        expect((await fs.readFile(log, 'utf8')).split('\n')).toHaveLength(2);
    }, 30000);

    it('changes neither stdout nor the exit code, even when it cannot be written', async () => {
        const off = await runAf(REQUEST);
        const on = await runAf(REQUEST, { AF_REQUEST_LOG: log });
        const missing = path.join(cwd, 'missing', 'requests.log');
        const failing = await runAf(REQUEST, { AF_REQUEST_LOG: missing });

        expect(off.exitCode, off.stderr).toBe(0);
        expect(off.stdout).not.toBe('');
        expect(on).toEqual(off);
        expect(failing).toEqual({ ...off, stderr: expect.stringContaining(missing) });
    }, 30000);
});
