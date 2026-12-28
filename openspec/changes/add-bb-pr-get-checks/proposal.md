# Read one pull request's builds and conflicts with `af bb pr get <id> --checks`

## Why

The only way to read a pull request's merge conflicts today is the Conflicts column of `pr list --checks` / `pr mine --checks`, which fetches the signals of every open pull request the list shows: about three requests each. A user whose board re-reads one pull request's conflicts after each push reported that, in a repository with eight open pull requests, this costs about 31 requests where 3 or 4 would do, against the 1,000 requests an hour a token gets. The same request also asks for the result in `--json`, which the list form does not give.

## What Changes

- `af bb pr get <id> --checks` also fetches that pull request's build statuses and conflicts (the same two signals as the list columns), when it is `OPEN`. Cost: the pull request, its statuses, and the conflicts call with its redirect, so 4 requests, more only when the statuses span pages.
- The human output gains `Builds` and `Conflicts` rows in the field table, in the list's cell wording, and a `## Conflicts` section that lists the conflicting paths. The list can only show a count.
- `af bb pr get <id> --checks --json` prints the pull request object with one added member, `checks`, holding the summaries and the raw data. Without `--checks`, `pr get` and its JSON are unchanged.
- The signals stay informational: a signal that cannot be fetched shows `?` with a warning on stderr, and the exit code does not depend on builds or conflicts.
- Not included: a separate `af bb pr conflicts <id>` command (the request offered either form), and any change to `pr list --checks --json`, which stays the raw array.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bitbucket-command`: new requirements for merge signals on a single pull request, in the table and in JSON.

## Impact

- `commands/bitbucket.ts` (`pr get`, help text), `bitbucket/lib/formatters.ts` (`formatPullRequest`), `bitbucket/lib/signals.ts` (a JSON shape for the signals), `bitbucket/lib/types.ts`, and their tests. `listPullRequestSignals` is reused as it is.
- `README.md` and `CLAUDE.md` (Bitbucket command reference).
- No new dependency. Read-only: every request is a GET.
