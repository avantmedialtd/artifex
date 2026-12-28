# Keep the pull request state filter when `pr list` and `pr mine` also filter by draft or author

## Why

`af bb pr list --state OPEN --ready` lists merged and declined pull requests too. af sends the state as `state=OPEN` and the draft filter as `q=draft=false`, and Bitbucket ignores the `state` parameter whenever `q` is present. A user reported this on 2026-12-21: the command ran for more than 120 s and listed 2 OPEN and 8 MERGED pull requests, because the list then pages through the repository's whole history. With `--checks` or `--limit` the wrong set is also what gets checked and counted.

Reproduced on 2026-12-28 against `avantmedialtd/sandbox` (1 OPEN, 3 DECLINED pull requests):

| Request | Result |
|---|---|
| `state=OPEN` | 1 OPEN |
| `state=OPEN&q=draft=false` | 1 OPEN, 3 DECLINED |
| `state=MERGED&q=draft=false` | 1 OPEN, 3 DECLINED |
| `state=DECLINED&q=author.uuid="…"` | 1 OPEN, 3 DECLINED |
| `q=state="OPEN" AND draft=false` | 1 OPEN |
| `q=state="DECLINED" AND draft=false` | 3 DECLINED |
| `q=(state="OPEN" OR state="DECLINED") AND draft=false` | 1 OPEN, 3 DECLINED |

The workspace endpoint behind `pr mine` (`/workspaces/{ws}/pullrequests/{account}`) behaves the same way, and so does `--author`, which has sent a `q` since before the draft filter existed.

## What Changes

- When `pr list` or `pr mine` sends a `q` filter (`--draft`, `--ready`, `--author`), the state filter is also written into `q`, as its first clause: `state="OPEN" AND draft=false`. `--state ALL` becomes a parenthesized `OR` of the four states.
- The `state` query parameters are still sent as today. Without a `q` filter the request does not change at all.
- No new flags, no change to output, no extra requests.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bitbucket-command`: the draft filter requirement gives the exact `q` value, which now starts with the state clause; a new requirement says that the state filter holds when a `q` filter is present.

## Impact

- `bitbucket/lib/filters.ts` (the `q` builder), `bitbucket/lib/client.ts` (`listPullRequests`, `listWorkspacePullRequestsForUser`), and their tests.
- `CLAUDE.md` (the Drafts paragraph names the `q` value) and the archived design's claim that `state` and `q` combine.
- Users of `--ready`, `--draft` or `--author` with any `--state` get fewer rows than before: the rows that should never have been listed are gone. A script that relied on the wrong output would notice.
