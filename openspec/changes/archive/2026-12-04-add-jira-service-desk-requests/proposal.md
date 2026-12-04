# Create Jira Service Management requests with a request type

## Why

`af jira create --project SD …` creates a platform issue through `POST /rest/api/3/issue`. In a Jira Service Management project such an issue has no Customer Request Type: it does not appear in the portal, SLAs and queues that depend on the request type skip it, and an automation rule has to fill the type in afterwards (as happened on SD-1837048).

Jira Service Management has its own create endpoint, `POST /rest/servicedeskapi/request`, which takes a service desk and a request type and creates the request the way the portal does. af already uses that API for internal and public comments, but it cannot create a request or list the request types of a service desk.

## What Changes

- **`af jira request create`** creates a request through `POST /rest/servicedeskapi/request`.
    - `--service-desk <id|project-key>` and `--request-type <id|name>` are required.
    - `--summary`, `--description` / `--description-file`, repeatable `--field name=value` and `--field-json` give the field values.
    - The description is markdown converted to ADF, as for `af jira create`. The request is sent with `isAdfRequest: true`.
    - A `--field` name is resolved against the fields of the request type: field ID, `af.json` alias, the field's name in the portal, and last the Jira field name. The value is encoded by the field's schema, and a value of a field with a fixed list of valid values is checked against that list before anything is sent.
    - When Jira rejects the request with 400, the error also lists the required fields of the request type that were not given.
- **`af jira request types <service-desk>`** lists the request types of a service desk with their IDs.
- **`af jira request fields <service-desk> <request-type>`** lists the fields a request type takes: ID, name, type, whether it is required, and its valid values. It is the request-type twin of `af jira fields --project … --type …`.
- A service desk is given by its numeric ID or by its project key. A request type is given by its numeric ID or by its name (case ignored).
- All three reject unknown options and extra arguments, accept `--name=value`, and support `--json`.
- Help text (`af jira --help`), `README.md` and the Jira section of `CLAUDE.md` document the commands.

Explicitly **not** part of this change:

- `af jira create` is unchanged. It does not detect a service desk project or redirect to the request API.
- Raising a request on behalf of a customer (`raiseOnBehalfOf`), request participants, and attachments on create (they need a temporary-attachment upload first).
- Listing service desks, and the other request operations (status, SLA, approvals, feedback).

## Capabilities

### New Capabilities

<!-- None: the behaviour extends the existing jira-command capability. -->

### Modified Capabilities

- `jira-command`: new requirements for creating a service desk request, service desk and request type references, field resolution and values, the required-field hint, request type discovery, strict option checking on the three commands, and their help.

## Impact

- `commands/jira.ts`: the `request` subcommand, its strict rules, two new options and the help text.
- New `jira/lib/service-desk.ts`: the Service Desk API calls, reference resolution and field-value encoding. `jira/lib/client.ts` exports a `requestServiceDesk` helper and reads the Service Desk API's `errorMessage` error shape.
- `jira/lib/formatters.ts`: tables for request types and request type fields.
- `jira/lib/fields/resolve-flags.ts`: the pair and JSON parsers are exported for reuse.
- No new dependency and no new top-level directory, so the `files` allowlist is unchanged.
- Verified on 2026-12-04 against a Free-plan service desk (`SUP` on the team's own site): `request types`, `request fields` and `request create` work as specified, Jira accepts `isAdfRequest` and renders the markdown, and the created requests carry their request type.
