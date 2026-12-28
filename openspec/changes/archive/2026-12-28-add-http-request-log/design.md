# Design

## Context

af sends HTTP requests from seven places, all through the global `fetch`: `atlassian/lib/request.ts` (`request`, `requestText`), `atlassian/lib/download.ts`, `bitbucket/lib/request.ts` (`bbUpload`), `jira/lib/client.ts` (three calls, with retries), `confluence/lib/client.ts`, `sonar/lib/request.ts` and `jenkins/lib/request.ts`. Nothing uses `node:http`, `node:https` or a subprocess for HTTP. `main.ts` calls `loadEnv()` (which reads `.env` from the working directory) and then `route(args)`.

`fetch` follows redirects by itself except in `download.ts`, which sets `redirect: 'manual'` and follows each hop with its own `fetch`. Bitbucket's `…/pullrequests/{id}/conflicts` is a redirect that `fetch` follows (302 to `…/file-conflicts/…`, checked 2026-12-28). Bitbucket sent no `X-RateLimit-*` headers on those responses, so af cannot read the remaining budget from the server; counting requests is the way to measure it.

## Goals / Non-Goals

**Goals:**

- One line per request, for every product, with no change at the call sites.
- The number of lines a call adds is the number of requests it made.
- Nothing secret in the log.
- No behaviour change when the variable is not set.

**Non-Goals:**

- A `requests` member in `--json` output. It would change the JSON shape of every command, many of which print a raw API array.
- A count line on stderr, a summary command, log rotation, or enforcing a budget. `wc -l`, `grep` and `awk` over the log do the first two.
- Requests made by programs af starts (`git`, `claude`, `npm`).

## Decisions

### D1: An environment variable holding a path

`AF_REQUEST_LOG=/path/to/af-requests.log`. A relative path is resolved against the working directory. Empty or unset means off.

- It works for every command without touching any of the hand-written argument parsers, several of which reject unknown options.
- A tool that calls af (the requester's board) sets it once for all its calls.
- Only the process environment counts. The log is installed before `loadEnv()`, and the `af` launcher always sets the variable for the Bun process it starts (to the real value or to the empty string), because Bun reads `.env` files by itself and never replaces a variable that is set. So a `.env` file cannot set it: af is often run inside checkouts, and a hostile `.env` could otherwise make af append lines, whose path field it can influence, to any file the user can write, such as a shell startup file. (Found in review after the first implementation, which read `.env` too.)
- A file, opened for append, collects the lines of many af processes, which is what measuring a shared token needs. On Unix `/dev/stderr` gives the lines on stderr for a single call.

Alternative: a global `--request-log <path>` flag. Rejected: the router would have to strip it before every command's own parser, and a caller would have to add it to every call.

### D2: Wrap the global `fetch` once at startup

`utils/request-log.ts` exports `installRequestLog(env = process.env)`. When the variable is set, it replaces `globalThis.fetch` with a wrapper that calls the original, and writes the line when the response headers arrive or the call rejects. `main.ts` calls it before `loadEnv()` (see D1). The wrapper returns the original promise's result or rethrows its error unchanged, and it never reads the body.

This covers the seven call sites and any added later. Tests are not affected: they replace `fetch` themselves and never run `main.ts`.

Alternative: a logging call inside each request helper. Rejected: seven places today, and the next helper would silently be missing from the log.

### D3: Line format

Space-separated, one request per line:

```
2026-12-28T10:15:02.123Z GET 200 182ms api.bitbucket.org /2.0/repositories/ws/repo/pullrequests
```

1. the time the request was sent, ISO 8601 in UTC with milliseconds;
2. the method, upper case (`GET` when none is given);
3. the HTTP status, or `ERR` when the request got no response (network error, abort);
4. the time until the response headers arrived, in whole milliseconds with `ms`;
5. the host, with the port when the URL has one;
6. the path, percent-encoded as sent.

The path comes last, so a path that somehow holds a space cannot shift the other fields. The URL's query string, fragment and user information are never written: Atlassian's pre-signed media URLs carry their signature in the query, and a `q` filter can hold names. Neither headers nor bodies are written.

### D4: Redirects that `fetch` follows are two lines

The wrapper sees one call and one response. When `response.redirected` is true, it writes a line for the URL that was asked, with the status `3xx` and the duration `-`, and then the normal line for `response.url`, the URL that answered. So the conflicts call logs two lines, which matches the two requests the server received.

A chain of more than one redirect still logs two lines, since `fetch` does not expose the hops between. The limitation is documented. `download.ts` is exact already, because it sends each hop itself.

Alternative: force `redirect: 'manual'` in the wrapper and follow the hops there. Rejected: the wrapper would then decide which headers cross an origin, which `fetch` and `download.ts` do carefully today, and a logging option must not be able to change where credentials go.

### D5: Writing

Each line is written with one synchronous append (`appendFileSync`, flag `a`). A line is far below the size at which appends from several processes can interleave, and a synchronous write cannot be lost when the command exits right after its last request. The file is created on the first line; its directory is not created.

If a write fails, af prints one warning on stderr naming the path and the cause, stops logging for the rest of the process, and the command carries on with its own exit code.

### D6: Lines appear in completion order

The time in a line is when the request was sent, but a line is written when the response arrives, so parallel requests can appear out of time order. Sort on the first field when order matters; counting is not affected.

## Risks / Trade-offs

- [A redirect chain longer than one hop is counted short] → D4; the only followed redirect on a counted API today is the single-hop conflicts call.
- [The log grows without bound] → it is opt-in and the user chooses the path; rotation is left to the user.
- [The path of a request can itself be sensitive, e.g. an issue key or a filename] → the log is a local file the user asked for; the documentation says what a line holds.
- [Replacing `globalThis.fetch` could change behaviour for a caller that relies on a Bun-specific `fetch` property] → the wrapper passes all arguments through and copies the original's own properties; task 1.3 runs real commands with the log on.

## Open Questions

- Whether Bitbucket counts the hop of a redirect against the hourly limit is not documented. The log records both lines either way; it only affects how a reader turns lines into budget.
