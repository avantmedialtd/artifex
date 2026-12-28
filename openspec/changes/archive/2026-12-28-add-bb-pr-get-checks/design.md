# Design

## Context

`listPullRequestSignals(prs)` in `bitbucket/lib/client.ts` already fetches, for each `OPEN` pull request, every page of `…/statuses?pagelen=100` and the first page of `…/conflicts`, and records a failure as `{ error }` instead of throwing. `summarizeBuilds` and `summarizeConflicts` in `signals.ts` turn the raw data into the list cells, and `groupSignalFailures` builds the stderr warnings. `pr get` is one `GET …/pullrequests/{id}` rendered by `formatPullRequest`; `--checks` is already a known boolean flag of the `bb` parser.

Checked against `avantmedialtd/sandbox` on 2026-12-28: `…/pullrequests/4/conflicts` answers 302 to `…/file-conflicts/{spec}?from_pullrequest_id=4` on `api.bitbucket.org`, and that answers `{"values":[],"pagelen":500,"size":0,"page":1}`. So one page holds up to 500 conflicts and carries a `size`.

## Goals / Non-Goals

**Goals:**

- One pull request's builds and conflicts for a fixed, small number of requests.
- The same meaning as the list columns, so a reader of both never sees them disagree.
- A JSON form a script can gate on.

**Non-Goals:**

- A merge verdict ("mergeable" / "blocked"). Bitbucket Cloud has no public merge-check API (BCLOUD-22014); the list columns make the same choice.
- Making `pr list --checks --json` return signals. Its contract is the raw array.
- Following a second page of conflicts (more than 500).

## Decisions

### D1: A flag on `pr get`, not a new `pr conflicts` command

The requester accepts either. `--checks` already means "builds and conflicts" on the two list commands, so the same flag on `pr get` needs no new vocabulary, and a caller that wants the pull request and its signals gets both in one call. A `pr conflicts <id>` command would save one request (the statuses) for a caller that wants only conflicts, at the price of a second command to document and keep in step.

Alternative considered: both. Rejected until someone needs the saved request; an alias can be added later without changing this design.

### D2: Reuse `listPullRequestSignals([pr])`

It already skips a pull request that is not `OPEN`, captures failures, and takes the API URL from the pull request's own `links.self`. Calling it with a one-element array gives `pr get` the list's exact behaviour. No client change.

### D3: Human output

Two rows after `Updated` in the field table, with the list's cell text: `| Builds | ✗ 1 failed |`, `| Conflicts | ✗ 2 |`; `—` in both for a pull request that is not `OPEN`; `?` for a signal that failed. The cell functions in `formatters.ts` are reused, not copied.

When there are conflicts, a `## Conflicts` section follows the table and comes before `## Description`: one `- \`path\`` line per conflict, with the conflict's `scenario` or `message` after it when Bitbucket sends one. A path is untrusted text: backticks and control characters in it are replaced as the attachment tables do. If more conflicts exist than the section lists (the page has a `next` and no `size`, or its `size` is larger than the number of entries), a last line says so.

`formatPullRequest(pr, signals?)` takes the signals as an optional second argument: `undefined` (no `--checks`) renders exactly today's output.

### D4: JSON output

`pr get <id> --checks --json` prints the raw pull request with one added member:

```json
{
    "id": 42,
    "…": "…",
    "checks": {
        "builds": { "state": "failed", "count": 1, "statuses": [] },
        "conflicts": { "count": 2, "more": false, "values": [] }
    }
}
```

- `builds.state` and `count` are `summarizeBuilds`' result (`failed` / `stopped` / `running` / `passed` / `none`); `statuses` are the raw statuses of the head commit, the ones the summary counts. `signals.ts` gets a function that returns the head-commit statuses, and `summarizeBuilds` uses it, so the two cannot differ.
- `conflicts.count` and `more` are `summarizeConflicts`' result; `values` are the raw conflict entries of the page.
- A signal that failed is `{ "error": { "status": 403, "message": "…" } }` in place of its object.
- `checks` is `null` for a pull request that is not `OPEN`.

This differs from the lists, where `--checks --json` is a no-op with a notice. There the output is an array of raw objects that scripts already parse, and signals for many pull requests are the expensive case. Here the member is added only when the caller asks for it, and Bitbucket's pull request object has no `checks` member to collide with.

Alternative: a wrapper `{ pullRequest, checks }`. Rejected: `pr get --json | jq .state` would stop working as soon as `--checks` is added.

### D5: Failures and exit code

As in the lists: a failed signal renders `?`, `groupSignalFailures` prints its warning on stderr, and the exit code stays 0. If the pull request itself cannot be fetched, the command fails as today and no signal request is made.

## Risks / Trade-offs

- [A conflicts-only caller pays for the statuses request too] → 4 requests instead of 3, against about 31 today. See D1 for the way out.
- [The redirect behind `…/conflicts` counts as a request against the rate limit] → nothing af can avoid: the target URL contains both commit hashes and is not documented as stable, so af keeps calling the documented endpoint.
- [A pull request with more than 500 conflicts shows the first 500] → the output says that more exist.
