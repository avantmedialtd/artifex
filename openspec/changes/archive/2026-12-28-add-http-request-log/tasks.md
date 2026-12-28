# Tasks

## 1. Request log

- [x] 1.1 Create `utils/request-log.ts`:
    - a pure `formatRequestLogLine({ time, method, status, durationMs, url })` (design D3) that takes the host and the path from the URL and nothing else;
    - `installRequestLog(env = process.env)`, which does nothing when `AF_REQUEST_LOG` is unset or empty, and otherwise replaces `globalThis.fetch` with the wrapper of design D2 and D4, writing as in D5. It returns a function that restores the original `fetch`, for tests.
    - The wrapper reads the method and the URL from a string, a `URL` or a `Request` first argument and from `init.method`.

    Verify in `utils/request-log.test.ts` (a temp directory for the file, a stub as the original `fetch`): the exact line for a GET; POST and 201; a host with a port; the query string, fragment and user information dropped; a `Request` object as input; `ERR` on a rejection, with the same error rethrown; the two lines of a redirected response; lines appended to an existing file; a relative path; unset and empty (the global `fetch` is not replaced); a path that cannot be written (one warning for three requests, the responses still returned); and that the response object the caller gets is the one the original returned.
- [x] 1.2 Call `installRequestLog()` in `main.ts` between `loadEnv()` and `route(args)`. Verify in `integration.test.ts` (or the nearest existing spawn-based test): a command that makes no request leaves no file, and `AF_REQUEST_LOG` set through a `.env` file is honoured.
- [x] 1.3 Run real commands with the log on and read the log (needs credentials; if there are none, say so and skip): `af bb whoami` adds one line; `af bb pr list --checks --workspace avantmedialtd --repo sandbox` adds the list line, and per open pull request a statuses line and the two conflicts lines (`3xx`, then `200` on `/file-conflicts/`); `af jira get <key>` and `af confluence spaces` each add lines; no line contains `?`, the token or `Authorization`; and each command's stdout is the same as without the variable.
- [x] 1.4 Document it:
    - `README.md`, under "Authentication & configuration": the variable, the line format with an example, what is never logged, the redirect rule and its limit, and two recipes (`wc -l` for a call; lines of the last hour for one host with `awk`).
    - `CLAUDE.md`: `request-log.ts` in the `utils/` tree, and a short section with the same facts and the reason there is no `requests` JSON member.
    - `af help`: one line naming `AF_REQUEST_LOG`.

    Verify the README recipes run as written against a log produced in 1.3 or by the tests, and that `bun run format:check` and `bun run spell:check` pass.

## 2. Checks

- [x] 2.1 Run `bun run lint`, `bun run format:check`, `bun run spell:check` and `bun run test`; all pass. Run `npm pack --dry-run` and verify `utils/request-log.ts` is in the tarball.
