import { appendFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface RequestLogEntry {
    /** When the request was sent. */
    time: Date;
    method: string;
    /** The HTTP status, `3xx` for a redirect that `fetch` followed, or `ERR` without a response. */
    status: number | '3xx' | 'ERR';
    /** Until the response headers arrived; null when it is not known. */
    durationMs: number | null;
    url: URL;
}

/**
 * One line of the request log, without its newline: time, method, status,
 * duration, host and path. Of the URL only the host and the path are used: a
 * query string can hold a signature or a name, so it never reaches the log, and
 * neither do the fragment and the user information. The path comes last, so
 * nothing in it can shift another field.
 */
export function formatRequestLogLine(entry: RequestLogEntry): string {
    return [
        entry.time.toISOString(),
        entry.method.toUpperCase(),
        entry.status,
        entry.durationMs === null ? '-' : `${Math.round(entry.durationMs)}ms`,
        entry.url.host,
        entry.url.pathname,
    ].join(' ');
}

/**
 * When `AF_REQUEST_LOG` holds a path, replace the global `fetch` with one that
 * appends a line to that file for every HTTP request. Every request af sends
 * goes through the global `fetch`, so this covers each command, page and retry
 * without a change at the call sites.
 *
 * The caller gets the original's response or error unchanged, and the body is
 * never read here. Returns a function that puts the original `fetch` back.
 */
export function installRequestLog(env: NodeJS.ProcessEnv = process.env): () => void {
    if (!env.AF_REQUEST_LOG) return () => {};

    const path = resolve(env.AF_REQUEST_LOG);
    const original = globalThis.fetch;
    let writable = true;

    // Synchronous, so that no line is lost when the command exits right after
    // its last request, and lines of several af processes do not interleave.
    function write(...entries: RequestLogEntry[]): void {
        if (!writable) return;
        try {
            appendFileSync(path, entries.map(e => `${formatRequestLogLine(e)}\n`).join(''));
        } catch (err) {
            writable = false;
            const cause = err instanceof Error ? err.message : String(err);
            console.error(`Warning: cannot write the request log ${path}: ${cause}`);
        }
    }

    async function loggedFetch(input: string | URL | Request, init?: RequestInit) {
        // Read before the call: the caller may change its URL object afterwards.
        const request = input instanceof Request ? input : undefined;
        const url = httpUrl(request?.url ?? String(input));
        const method = init?.method ?? request?.method ?? 'GET';
        const time = new Date();
        const start = performance.now();

        let response: Response;
        try {
            response = await original(input, init);
        } catch (err) {
            const durationMs = performance.now() - start;
            if (url) write({ time, method, status: 'ERR', durationMs, url });
            throw err;
        }

        const durationMs = performance.now() - start;
        if (url) {
            const { status } = response;
            const answered = response.redirected ? httpUrl(response.url) : null;
            if (answered) {
                // `fetch` followed a redirect: the server got at least two requests.
                write(
                    { time, method, status: '3xx', durationMs: null, url },
                    { time, method, status, durationMs, url: answered },
                );
            } else {
                write({ time, method, status, durationMs, url });
            }
        }
        return response;
    }

    // Bun's fetch has properties of its own, such as `preconnect`.
    globalThis.fetch = Object.assign(loggedFetch, original);
    return () => {
        globalThis.fetch = original;
    };
}

// Null for a URL that sends no HTTP request: one that does not parse, or
// another scheme (all of a `data:` URL is its path, so it must not be logged).
function httpUrl(url: string): URL | null {
    const parsed = URL.canParse(url) ? new URL(url) : null;
    return parsed && /^https?:$/.test(parsed.protocol) ? parsed : null;
}
