# Tasks

## 1. Signal shapes

- [x] 1.1 In `bitbucket/lib/signals.ts`, extract the head-commit filter of `summarizeBuilds` into an exported function and make `summarizeBuilds` use it. Verify the existing `signals.test.ts` cases pass unchanged, and add a case for the new function.
- [x] 1.2 In `signals.ts`, add a pure function that turns `(pr, PullRequestSignals | null)` into the `checks` JSON value of design D4 (`null` when the signals are `null`; `{ error }` per failed signal), with its type in `types.ts`. Verify with tests for: both signals present, each signal failed, not `OPEN`, and `more` true.

## 2. Human output

- [x] 2.1 In `bitbucket/lib/formatters.ts`, give `formatPullRequest` an optional signals argument (design D3): the Builds and Conflicts rows from the existing cell functions, and the `## Conflicts` section with escaped paths, the scenario or message, and the "more exist" line. Without the argument the output is today's, byte for byte. Verify in `formatters.test.ts`: no argument (unchanged), conflicts listed, no conflicts (no section), not `OPEN` (`—`), failed signal (`?`), a path containing a backtick and a newline, and `more`.

## 3. Command

- [x] 3.1 In `commands/bitbucket.ts`, make `pr get` honour `--checks`: after the pull request is fetched, call `client.listPullRequestSignals([pr])`, print the table or the JSON with `checks` (design D4), then the `groupSignalFailures` lines on stderr; exit 0 (design D5). Verify in `commands/bitbucket.test.ts`: the requests made with and without the flag, a `MERGED` pull request (no signal request), `--json` with and without the flag, a failed signal (warning on stderr, exit 0, valid JSON), and a failed pull request fetch (exit 1, no signal request).
- [x] 3.2 Update the `bb` help text (`pr get <id> [--checks]`, and the `--checks` cost note), the Bitbucket section of `README.md`, and `CLAUDE.md` (command list, and a paragraph next to the list `--checks` paragraph covering the output, the `checks` JSON member, the request cost and why the lists' JSON differs). Verify `bun run format:check` and `bun run spell:check` pass.

## 4. Checks

- [x] 4.1 Run `bun run lint`, `bun run format:check`, `bun run spell:check` and `bun run test`; all pass.

## 5. Live check (read-only, needs Bitbucket credentials)

- [x] 5.1 Run `af bb pr get 4 --checks --workspace avantmedialtd --repo sandbox`, with and without `--json`: the Builds and Conflicts rows appear, the JSON has a `checks` member, and the exit code is 0. Run it for a declined sandbox pull request too: both rows read `—` and `checks` is `null`. If there are no credentials, say so and skip.
