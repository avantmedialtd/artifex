## 1. Verify the API

- [x] 1.1 Confirm the schedule endpoints, the POST body and the cron format from the Bitbucket API spec
- [x] 1.2 Check the internal artifacts endpoint with an API token (403: not buildable, left out of this change)
- [x] 1.3 Run list, create, disable, enable and delete against `avantmedialtd/sandbox` with never-firing schedules (cron year 2099), and delete every schedule created

## 2. Implementation

- [x] 2.1 Add the schedule types and `bitbucket/lib/schedules.ts` (`checkCronPattern`, `parseSelector`, `buildScheduleBody`)
- [x] 2.2 Add `listSchedules`, `createSchedule`, `setScheduleEnabled` and `deleteSchedule` to the client
- [x] 2.3 Add `formatScheduleList`
- [x] 2.4 Add `pipeline schedule <list|create|delete|enable|disable>` to the handler, with strict argument rules

## 3. Tests and docs

- [x] 3.1 Unit tests for the schedules module, the client URLs and bodies, the formatter and the handler
- [x] 3.2 Update the `af bitbucket` help text, `README.md` and `CLAUDE.md`
- [x] 3.3 Run tests, lint, format check and spell check
