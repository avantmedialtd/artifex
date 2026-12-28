# Log every HTTP request af makes to a file when `AF_REQUEST_LOG` is set

## Why

One af call can be many HTTP requests: a list follows every page, `--checks` adds about three per pull request, and a retry sends a request again. Several tools often share one Bitbucket token, which gets 1,000 requests an hour, and today nobody can measure what af spends of it. A user asked for a way to count the requests behind each af call.

## What Changes

- When the environment variable `AF_REQUEST_LOG` holds a file path, af appends one line to that file for every HTTP request it sends: the time, the method, the status, the duration, the host and the path.
- It covers every command that talks to a server (Jira, Confluence, Bitbucket, SonarQube, Jenkins, downloads), including each page, each retry and each redirect af learns of.
- The line never contains a query string, a header or a body, so no token or pre-signed URL signature reaches the log.
- Without the variable nothing changes: no file, no output, no extra work. Command output, `--json` shapes and exit codes are the same with and without it.
- A log that cannot be written produces one warning on stderr and never fails the command.

The request offered two forms: a `requests` count in each `--json` output or on stderr, or a request log. This change is the log. The count per call is the number of lines the call added, and the log also answers "what did this token spend in the last hour" across calls and across tools, which a per-call count cannot.

## Capabilities

### New Capabilities

- `http-request-log`: the opt-in log of af's outgoing HTTP requests: when it is written, what a line holds, and what it must never hold.

### Modified Capabilities

None.

## Impact

- New `utils/request-log.ts`, installed from `main.ts` before `.env` is loaded, with tests. No change to the request helpers of the individual products.
- `README.md` (configuration), `CLAUDE.md`, and the `af help` text.
- `utils/**/*.ts` is already in the `package.json` `files` allowlist; no new dependency.
