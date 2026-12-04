## Context

`af jira create` posts to the platform issue API. Jira Service Management requests need `POST /rest/servicedeskapi/request` with `{ serviceDeskId, requestTypeId, requestFieldValues }` to get a Customer Request Type. af already talks to `/rest/servicedeskapi` for `comment --internal` / `--public` (`addServiceDeskComment`), with a hand-written `fetch`.

The Service Desk API differs from the platform API in three ways that matter here:

- Lists are paged with `start` / `limit` and answer `{ values, isLastPage }`.
- Errors come as `{ errorMessage }`, or as `{ errors: [{ errorMessage }] }` (an unknown project key), not `{ errorMessages, errors }`.
- A request type has its own field list (`GET /servicedesk/{id}/requesttype/{id}/field`), with the names shown in the portal, `required`, `validValues` and a `jiraSchema` in the platform's schema shape.

## Goals / Non-Goals

**Goals:**

- Create a request with a request type from the command line, with the same prose and `--field` conventions as `af jira create`.
- Let the user find the IDs and field names the create call needs.

**Non-Goals:**

- Changing `af jira create`, raising on behalf of a customer, participants, attachments on create, and the rest of the request API.

## Decisions

### D1. A `request` subcommand with actions

`af jira request create | types | fields`, shaped like `worklog <action>`. The alternative, flags on `af jira create` (`--request-type`), would mix two endpoints with different field sets (`--priority`, `--labels`, `--parent` have no direct counterpart) behind one command.

### D2. Service desk: ID or project key

Bare digits are the service desk ID and are used as they are. Anything else is looked up with `GET /servicedesk/{ref}`, which accepts a project key, and the `id` of the answer is used. The create body needs the ID, so a key always costs one request.

### D3. Request type: ID or name

Bare digits are the request type ID. Anything else is matched against the names of the service desk's request types, ignoring case, over every page of the list. No match is an error that lists the names; several matches is an error that lists their IDs.

### D4. `--field` resolves against the request type's fields

`request create` always fetches the request type's fields (one GET). A `--field` name resolves in this order:

1. a field ID of the request type (`summary`, `customfield_10010`);
2. an `af.json` alias whose ID is a field of the request type;
3. the field's name in the request type (the portal label), ignoring case; two fields with the same name is an error;
4. the Jira field name through the instance-wide field registry, when the resolved ID is a field of the request type.

Step 4 exists because the portal label often differs from the Jira name ("How urgent is it?" for Urgency), and it is the only step that may fetch the field catalog (cached 24 h). A name that matches nothing is an error that lists the request type's fields. `--field-json` is merged last, unresolved, as on `af jira create`.

### D5. Value encoding

The field's `jiraSchema` goes through the existing `mapSchemaType` and `encode`, with these additions:

- A field with `validValues` and an option-like schema (`option`, `priority`, or an array of options): the value is matched against each valid value's label, then its `value`, ignoring case, and sent as `{ id: <value> }`. No match is an error that lists the labels, before any write.
- `priority` without valid values: `{ name }`.
- An array of strings (labels): the comma-separated list.
- A multi-line text field (`…:textarea` custom type): markdown converted to ADF, since the request is sent with `isAdfRequest: true`.
- Anything else unknown (cascading selects, attachments) is passed through with the encoder's existing warning; `--field-json` is the escape hatch.

### D6. Description as ADF

The description is markdown converted with `textToAdf`, and the body carries `isAdfRequest: true`. Atlassian marks that flag experimental. The alternative, sending the text as typed (wiki markup, as `comment --internal` does), would make `request create` the only create command where markdown does not render.

### D7. No local required-field check

af does not refuse a request for a missing required field: a request type can fill a required field from a hidden preset or a default, and a wrong local check would block a valid request. Instead, when the POST answers 400, the error gets one more line naming the required fields of the request type that were not given. `--summary` is therefore optional on the command line.

### D8. One Service Desk API helper

`requestServiceDesk<T>(endpoint, init)` in `jira/lib/client.ts` goes through the shared `jiraFetch`, which now also reads both Service Desk error shapes. The new calls live in `jira/lib/service-desk.ts`. `addServiceDeskComment` keeps its own `fetch`; moving it is not needed here.

## Risks / Trade-offs

- **`isAdfRequest` is experimental.** → A run against a Free-plan service desk on 2026-12-04 showed Jira accepts it and stores the description with its formatting. If Jira ever rejects it, the error is Jira's own message and nothing is created.
- **Only simple request types were tried live** (summary and description). Option fields with valid values, and the registry fallback of D4, are covered by tests against the documented shapes.
- **Step 4 of D4 can pick a Jira field whose name equals another field's portal label.** → Step 3 runs first, and both are restricted to the fields of the request type.
