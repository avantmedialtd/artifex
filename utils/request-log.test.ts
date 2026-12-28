import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatRequestLogLine, installRequestLog } from './request-log.ts';

const TIME = new Date('2026-12-28T10:15:02.123Z');
const STAMP = String.raw`\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z`;

// A response as `fetch` gives it: `url` and `redirected` cannot be set through
// the constructor.
function response(status: number, url: string, redirected = false): Response {
    return Object.defineProperties(new Response('the body', { status }), {
        url: { value: url },
        redirected: { value: redirected },
    });
}

describe('formatRequestLogLine', () => {
    const line = (url: string, extra: object = {}) =>
        formatRequestLogLine({
            time: TIME,
            method: 'GET',
            status: 200,
            durationMs: 181.6,
            url: new URL(url),
            ...extra,
        });

    it('writes six fields for a GET', () => {
        expect(line('https://api.bitbucket.org/2.0/user')).toBe(
            '2026-12-28T10:15:02.123Z GET 200 182ms api.bitbucket.org /2.0/user',
        );
    });

    it('writes the method in upper case and the status of a write', () => {
        expect(line('https://example.com/issue', { method: 'post', status: 201 })).toBe(
            '2026-12-28T10:15:02.123Z POST 201 182ms example.com /issue',
        );
    });

    it('keeps the port in the host field', () => {
        expect(line('http://localhost:8080/api/json')).toBe(
            '2026-12-28T10:15:02.123Z GET 200 182ms localhost:8080 /api/json',
        );
    });

    it('drops the query string, the fragment and the user information', () => {
        expect(line('https://me:secret@example.com/a%20b?sig=abc#part')).toBe(
            '2026-12-28T10:15:02.123Z GET 200 182ms example.com /a%20b',
        );
    });

    it('writes - for an unknown duration', () => {
        expect(line('https://example.com/old', { status: '3xx', durationMs: null })).toBe(
            '2026-12-28T10:15:02.123Z GET 3xx - example.com /old',
        );
    });
});

describe('installRequestLog', () => {
    const realFetch = globalThis.fetch;
    const stub = vi.fn<typeof fetch>();
    let dir: string;
    let log: string;
    let restore: () => void;

    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), 'af-request-log-'));
        log = join(dir, 'requests.log');
        restore = () => {};
        stub.mockReset();
        stub.mockImplementation(async input =>
            response(200, input instanceof Request ? input.url : String(input)),
        );
        globalThis.fetch = stub;
    });

    afterEach(() => {
        restore();
        globalThis.fetch = realFetch;
        vi.restoreAllMocks();
        rmSync(dir, { recursive: true, force: true });
    });

    function install(path: string = log): void {
        restore = installRequestLog({ AF_REQUEST_LOG: path });
    }

    // The log's lines without their time and duration, which vary.
    function logged(): string[] {
        const text = readFileSync(log, 'utf8');
        expect(text.endsWith('\n')).toBe(true);
        return text
            .slice(0, -1)
            .split('\n')
            .map(line => {
                expect(line).toMatch(new RegExp(`^${STAMP} [A-Z]+ \\S+ (\\d+ms|-) \\S+ /\\S*$`));
                const [, method, status, , host, path] = line.split(' ');
                return `${method} ${status} ${host} ${path}`;
            });
    }

    it('logs a request and hands the arguments and the response through', async () => {
        const answer = response(200, 'https://example.com/a');
        stub.mockResolvedValue(answer);
        install();
        const init = { headers: { Authorization: 'Bearer not-a-real-token' } };

        const got = await fetch('https://example.com/a?q=private', init);

        expect(got).toBe(answer);
        expect(got.bodyUsed).toBe(false);
        expect(stub).toHaveBeenCalledExactlyOnceWith('https://example.com/a?q=private', init);
        expect(logged()).toEqual(['GET 200 example.com /a']);
        expect(readFileSync(log, 'utf8')).toMatch(
            new RegExp(`^${STAMP} GET 200 \\d+ms example\\.com /a\\n$`),
        );
    });

    it('reads the method from init', async () => {
        stub.mockResolvedValue(response(201, 'https://example.com/issue'));
        install();
        await fetch('https://example.com/issue', { method: 'post', body: 'private' });
        expect(logged()).toEqual(['POST 201 example.com /issue']);
    });

    it('accepts a URL and a Request, whose method init overrides', async () => {
        install();
        const request = new Request('https://example.com/b?q=1', { method: 'DELETE' });
        await fetch(new URL('http://localhost:8080/a?q=1'));
        await fetch(request);
        await fetch(request, { method: 'PUT' });
        expect(logged()).toEqual([
            'GET 200 localhost:8080 /a',
            'DELETE 200 example.com /b',
            'PUT 200 example.com /b',
        ]);
    });

    it('logs ERR for a request without a response and rethrows the same error', async () => {
        const failure = new TypeError('fetch failed');
        stub.mockRejectedValue(failure);
        install();
        await expect(fetch('https://example.com/down')).rejects.toBe(failure);
        expect(logged()).toEqual(['GET ERR example.com /down']);
    });

    it('logs nothing for a URL that sends no HTTP request', async () => {
        const failure = new TypeError('Invalid URL');
        stub.mockRejectedValueOnce(failure);
        install();
        await expect(fetch('no-host/a')).rejects.toBe(failure);
        await fetch('data:text/plain,private');
        expect(existsSync(log)).toBe(false);
    });

    it('logs a followed redirect as two lines', async () => {
        stub.mockResolvedValue(response(200, 'https://example.com/new?sig=abc', true));
        install();
        await fetch('https://example.com/old?q=1');
        expect(logged()).toEqual(['GET 3xx example.com /old', 'GET 200 example.com /new']);

        const [asked, answered] = readFileSync(log, 'utf8').split('\n');
        expect(asked).toMatch(/ 3xx - /);
        expect(answered).toMatch(/ 200 \d+ms /);
    });

    it('logs a redirect left to the caller as one line with its status', async () => {
        stub.mockResolvedValue(response(302, 'https://example.com/old'));
        install();
        await fetch('https://example.com/old', { redirect: 'manual' });
        expect(logged()).toEqual(['GET 302 example.com /old']);
    });

    it('appends to an existing file', async () => {
        writeFileSync(log, 'an earlier line\n');
        install();
        await fetch('https://example.com/a');
        await fetch('https://example.com/b');
        const lines = readFileSync(log, 'utf8').split('\n');
        expect(lines).toHaveLength(4);
        expect(lines[0]).toBe('an earlier line');
        expect(lines[2]).toContain('/b');
    });

    it('resolves a relative path against the working directory', async () => {
        install(relative(process.cwd(), log));
        await fetch('https://example.com/a');
        expect(logged()).toEqual(['GET 200 example.com /a']);
    });

    it.each([
        ['unset', {}],
        ['empty', { AF_REQUEST_LOG: '' }],
    ])('leaves the global fetch alone when the variable is %s', (_, env) => {
        restore = installRequestLog(env);
        expect(globalThis.fetch).toBe(stub);
    });

    it('warns once when the log cannot be written, and requests still work', async () => {
        const warning = vi.spyOn(console, 'error').mockImplementation(() => {});
        const path = join(dir, 'missing', 'requests.log');
        install(path);
        for (const name of ['a', 'b', 'c']) {
            expect((await fetch(`https://example.com/${name}`)).status).toBe(200);
        }
        expect(warning).toHaveBeenCalledOnce();
        expect(warning.mock.calls[0]![0]).toContain(path);
        expect(warning.mock.calls[0]![0]).toContain('ENOENT');
        expect(existsSync(path)).toBe(false);
    });

    it("keeps the original's own properties and restores the original", () => {
        const preconnect = () => {};
        globalThis.fetch = Object.assign(async () => new Response(), { preconnect });
        const original = globalThis.fetch;
        install();
        expect(globalThis.fetch).not.toBe(original);
        expect(globalThis.fetch).toHaveProperty('preconnect', preconnect);
        restore();
        expect(globalThis.fetch).toBe(original);
    });
});
