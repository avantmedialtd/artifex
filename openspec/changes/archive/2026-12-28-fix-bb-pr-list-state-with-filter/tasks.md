# Tasks

## 1. State clause in the query filter

- [x] 1.1 In `bitbucket/lib/filters.ts`, add the pure `withStateClause(q, state)` of design D1 (undefined `q` stays undefined; one state → `state="X" AND <q>`; `ALL` → the parenthesized `OR` group; omitted state means `OPEN`). Its comment says why it exists (Bitbucket ignores `state` when `q` is present, checked 2026-12-28) and that `q` must be `AND`-joined clauses. Update the file header and the `pullRequestQuery` comment. Verify with new cases in `bitbucket/lib/filters.test.ts` for each branch.
- [x] 1.2 In `bitbucket/lib/client.ts`, pass `withStateClause(opts.q, opts.state)` instead of `opts.q` to `withListParams` in `listPullRequests` and `listWorkspacePullRequestsForUser`, for the first URL and in `mapNext`; keep `appendStateParams` (design D2). Update the `q` doc comments of both option types. Verify in `bitbucket/lib/client.test.ts`: the decoded `q` and the `state` parameters for one state, for `ALL` and for no `q` (no `q` parameter at all), on both functions, and that a second page whose `next` URL has no `q` gets the composed `q`. Update the existing expectations that assert the old `q` values.
- [x] 1.3 Update the `q` expectations in `commands/bitbucket.test.ts` only where they break (the command still passes the bare filter to the client). Verify `bun run test` passes.
- [x] 1.4 Update the Drafts paragraph of `CLAUDE.md` (the filter "goes out as `q`…") to say that the state is the first clause of `q`, and why. Verify `bun run format:check` and `bun run spell:check` pass.

## 2. Checks

- [x] 2.1 Run `bun run lint`, `bun run format:check`, `bun run spell:check` and `bun run test`; all pass.

## 3. Live check (read-only, needs Bitbucket credentials)

- [x] 3.1 Against `avantmedialtd/sandbox`, run `af bb pr list --state <S> --ready --json` for `OPEN`, `DECLINED`, `MERGED` and `ALL`, and `af bb pr mine --workspace avantmedialtd --state DECLINED --ready --json`. Every returned pull request has the requested state (1 OPEN, 3 DECLINED, 0 MERGED on 2026-12-28), and `ALL` answers without HTTP 400. If there are no credentials, say so and skip.
