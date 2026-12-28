# Design

## Context

See proposal.md for the reproduction. Two functions build pull request list URLs: `listPullRequests` (repository) and `listWorkspacePullRequestsForUser` (workspace, used by `pr mine`). Both call `appendStateParams` for the `state` parameters and `withListParams(url, q)` for `fields` and `q`, on the first URL and on every `next` URL. The `q` string comes from `pullRequestQuery` in `bitbucket/lib/filters.ts`, which joins its clauses with ` AND `.

## Goals / Non-Goals

**Goals:**

- `--state` holds with `--draft`, `--ready` and `--author`, on both commands and on every page.
- A request without a `q` filter stays byte-for-byte what it is today.

**Non-Goals:**

- Moving the state into `q` for every list call. The plain `state` form is documented by Bitbucket and covered by the existing spec; there is no reason to change it.
- Fixing `--author`'s use of `author.nickname` (a separate question).

## Decisions

### D1: Add the state clause in the client, not in the command

The two list functions receive `state` and `q` separately, so they are where the two meet. They pass `q` through a new pure helper in `filters.ts`, `withStateClause(q, state)`, before `withListParams`:

- `q` undefined → undefined (no `q` is sent);
- one state → `state="OPEN" AND <q>`;
- `ALL` → `(state="OPEN" OR state="MERGED" OR state="DECLINED" OR state="SUPERSEDED") AND <q>`.

It reuses `pullRequestStates`, so an omitted state means `OPEN`, as it does for the parameters. The composed string is what `mapNext` re-applies, so later pages keep it.

Alternative: have `pullRequestQuery` take the state in `commands/bitbucket.ts`. Rejected: a future caller that passes a `q` to the client would silently lose the state again.

### D2: Keep sending the `state` parameters too

Bitbucket ignores them today when `q` is present, so they are harmless, and the result stays right if Bitbucket ever starts honouring both (they say the same thing). A request with `q=state="OPEN" AND draft=false&state=MERGED` returned only the OPEN pull request on 2026-12-28, so `q` is what decides.

Alternative: drop the parameters when `q` carries the state. Rejected: for `ALL` it would depend on Bitbucket applying no default state when `q` is present, which is observed but not documented.

### D3: `ALL` is an explicit `OR` group, not an absent clause

Leaving the state out of `q` for `ALL` returns every state today, but only because of the behaviour this change works around. The explicit group was verified with two states.

### D4: The caller's `q` is not wrapped in parentheses

`pullRequestQuery` only ever joins with ` AND `, so `state="OPEN" AND <q>` is unambiguous. The helper's comment states that precondition. Wrapping a single clause in parentheses was not verified against Bitbucket.

## Risks / Trade-offs

- [`SUPERSEDED` in a `q` state clause was not exercised: the sandbox has no superseded pull request] → the clause was accepted for `OPEN` and `DECLINED` with the same syntax; task 3.1 runs `--state ALL --ready` for real and checks for HTTP 400.
- [Bitbucket changes how `state` and `q` combine] → both carry the same states (D2), so any combination of them gives the same set.
