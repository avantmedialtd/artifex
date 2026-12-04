## 1. Service Desk API client

- [x] 1.1 Export `requestServiceDesk` from `jira/lib/client.ts` and read the `errorMessage` error shape in `jiraFetch`
- [x] 1.2 Add `jira/lib/service-desk.ts`: service desk lookup, paged request types, request type fields, create request
- [x] 1.3 Resolve a service desk (ID or project key) and a request type (ID or name)
- [x] 1.4 Resolve and encode `--field` values against the request type's fields; merge `--field-json`
- [x] 1.5 Tests for the client calls, resolution and encoding (`jira/lib/service-desk.test.ts`)

## 2. Command

- [x] 2.1 Add `request create | types | fields` to `commands/jira.ts`, with `--service-desk` and `--request-type`
- [x] 2.2 Add the strict rules for the three actions
- [x] 2.3 Add the 400 hint that names required fields not given
- [x] 2.4 Add formatters for request types and request type fields
- [x] 2.5 Command and formatter tests

## 3. Documentation

- [x] 3.1 Help text in `showJiraHelp`
- [x] 3.2 `README.md` and the Jira section of `CLAUDE.md`

## 4. Verification

- [x] 4.1 `bun run test`, `bun run lint`, `bun run format:check`, `bun run spell:check`, type check
- [x] 4.2 `openspec validate add-jira-service-desk-requests --strict`
- [x] 4.3 Run the three commands against a live service desk (`SUP`, Free plan); fix the list-shaped error body found there
