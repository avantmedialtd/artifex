# Manage Bitbucket pipeline schedules from af

## Why

Agents read Bitbucket pipelines, steps and logs with `af bb pipeline`, but scheduled pipelines (a nightly E2E run, for example) still have to be listed, created and removed in the Bitbucket UI. Bitbucket Cloud has a public, documented API for schedules, so af can cover them with the same authentication and `--workspace` / `--repo` resolution as the other pipeline commands.

The request that prompted this also asked for `af bb pipeline artifacts` (list and download a step's artifacts, such as a Playwright report). That part is not in this change, because it cannot be built on af's authentication:

- Bitbucket Cloud has no public API for step artifacts (BCLOUD-19330, open since 2019).
- The endpoint the web UI uses, `/internal/repositories/{ws}/{repo}/pipelines/{uuid}/artifacts`, answers an API token with 403 "This API is not accessible by this authentication mechanism". This was checked on 2026-12-16, on a private repository and on a public one where the same call succeeds anonymously.

## What Changes

- `af bb pipeline schedule list` lists the repository's schedules: UUID, enabled, branch, pipeline, cron pattern and creation date.
- `af bb pipeline schedule create --branch B --cron "<pattern>" (--custom NAME | --selector TYPE[:PATTERN])` creates an enabled schedule.
    - `--cron` is Bitbucket's 7-field pattern, in UTC. A pattern with another field count is rejected before any request. For a 5-field crontab pattern whose day-of-week is `*`, the error shows the 7-field equivalent.
    - `--custom NAME` runs a custom pipeline. `--selector` names any other definition, such as `default` or `branches:main`. Exactly one of the two is required.
- `af bb pipeline schedule delete <uuid>` deletes a schedule.
- `af bb pipeline schedule enable <uuid>` and `disable <uuid>` change the enabled state, which is the only thing Bitbucket lets a schedule update change. There is no `update`: a new cron pattern or target means delete and create.
- All five reject unknown options and extra positionals, and support `--json`.

## Impact

- Affected spec: `bitbucket-command` (new requirement).
- Code: `bitbucket/lib/schedules.ts` (new), `bitbucket/lib/client.ts`, `bitbucket/lib/formatters.ts`, `bitbucket/lib/types.ts`, `commands/bitbucket.ts`.
- Docs: `README.md`, `CLAUDE.md`, the `af bitbucket` help text.
- Token scopes: listing needs pipeline read, the other actions pipeline write.
