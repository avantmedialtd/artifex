# Design: Bitbucket pipeline schedules

## Decisions

- **D1. `pipeline schedule <action>`, not `pipeline schedules`.** It nests like `pr comment` and `pr task`, and leaves room for more actions.
- **D2. The cron pattern is passed through, never converted.** Bitbucket takes a 7-field pattern with seconds and a year, in UTC. A 5-field crontab pattern numbers the days of the week differently, so a silent conversion could schedule the wrong day. af rejects any other field count before the request, and shows the 7-field form only where it is unambiguous (day-of-week `*`).
- **D3. The pipeline to run is always named.** The API requires a selector. `--custom NAME` covers the usual scheduled pipeline, and `--selector TYPE[:PATTERN]` the rest. There is no default: Bitbucket accepts a selector for a pipeline that does not exist, so a wrong guess would create a schedule that fails at run time.
- **D4. `enable` / `disable` instead of `update`.** Bitbucket's PUT changes only `enabled`. A cron pattern sent in a PUT returns 200 and is ignored (BCLOUD-23880), so an `update --cron` would appear to work and do nothing.
- **D5. Schedules are created enabled.** A report (BCLOUD-22297) says `enabled: false` is ignored on POST. `disable` after `create` gives the same result with behavior that was verified.
- **D6. Schedule UUIDs are percent-encoded in the path**, as the schedule endpoints are reported to need. The existing pipeline calls are left as they are.

## Verified on 2026-12-16 (`avantmedialtd/sandbox`, API token)

- list, create, disable, enable and delete all succeed.
- `custom`, `default` and `branches:<name>` selectors are accepted, in a repository that has no `bitbucket-pipelines.yml`.
- A UUID works with and without braces.
- A schedule can take a few seconds to appear in the list after it is created.
- Every test schedule used the year 2099, so none could fire, and all were deleted.

## Not in this change

- **Step artifacts.** No public API exists, and the internal endpoint refuses API tokens (see the proposal).
- Schedule executions (`…/schedules/{uuid}/executions`), which nobody has asked for.
