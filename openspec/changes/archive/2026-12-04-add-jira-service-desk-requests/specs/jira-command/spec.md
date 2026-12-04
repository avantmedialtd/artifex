## ADDED Requirements

### Requirement: Jira Service Management request creation

`af jira request create` SHALL create a Jira Service Management request through `POST /rest/servicedeskapi/request` with `isAdfRequest: true`. `--service-desk` and `--request-type` SHALL be required. `--summary` SHALL set the summary, and `--description` or `--description-file <path|->` the description, converted from markdown to ADF. The command SHALL print the key of the created request, or with `--json` the raw response.

#### Scenario: Create a request with IDs

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira request create --service-desk 4 --request-type 25 --summary "VPN down" --description "Since **9am**"`
- **THEN** a request is sent to `POST /rest/servicedeskapi/request`
- **AND** its body has `serviceDeskId` `"4"`, `requestTypeId` `"25"` and `isAdfRequest` `true`
- **AND** `requestFieldValues.summary` is `VPN down`
- **AND** `requestFieldValues.description` is the ADF of the markdown
- **AND** the key of the created request is printed

#### Scenario: Missing service desk or request type

- **WHEN** the user runs `af jira request create --summary "X"`
- **THEN** an error naming `--service-desk` and `--request-type` is printed
- **AND** the exit code is 1
- **AND** no request is sent

#### Scenario: Description from stdin

- **WHEN** the user runs `af jira request create --service-desk 4 --request-type 25 --summary "X" --description-file -` with markdown on standard input
- **THEN** `requestFieldValues.description` is the ADF of that markdown

#### Scenario: JSON output

- **WHEN** the user runs `af jira request create --service-desk 4 --request-type 25 --summary "X" --json`
- **THEN** the response of the Service Desk API is printed as JSON

#### Scenario: An empty inline description sets none

- **WHEN** the user runs `af jira request create --service-desk 4 --request-type 25 --summary "X" --description ""`
- **THEN** `requestFieldValues` has no `description`

### Requirement: Jira service desk and request type references

The `af jira request` commands SHALL take a service desk as its numeric ID, or as its project key, resolved through `GET /rest/servicedeskapi/servicedesk/{key}`. They SHALL take a request type as its numeric ID, or as its name, matched ignoring case against every page of the service desk's request types. A name that matches no request type, or several, SHALL be an error.

#### Scenario: Service desk by project key and request type by name

- **GIVEN** the service desk of project `SD` has ID `4` and a request type `Report an incident` with ID `25`
- **WHEN** the user runs `af jira request create --service-desk SD --request-type "report an incident" --summary "VPN down"`
- **THEN** the request is created with `serviceDeskId` `"4"` and `requestTypeId` `"25"`

#### Scenario: IDs cost no lookup

- **WHEN** the user runs `af jira request create --service-desk 4 --request-type 25 --summary "X"`
- **THEN** neither the service desk nor the list of request types is requested

#### Scenario: Unknown request type name

- **WHEN** the user runs `af jira request create --service-desk 4 --request-type "Nope" --summary "X"`
- **THEN** an error naming `Nope` and listing the request types of the service desk is printed
- **AND** the exit code is 1
- **AND** no request is created

### Requirement: Jira request field resolution

`af jira request create` SHALL accept repeatable `--field <name>=<value>`. A name SHALL resolve against the fields of the request type, in this order: a field ID; an `af.json` custom field alias; the field's name in the request type, ignoring case; the Jira field name from the field registry. A name that matches no field, or several by name, SHALL be an error that lists the request type's fields, before any request is created.

#### Scenario: Field by Jira name when the portal label differs

- **GIVEN** request type 25 shows `customfield_10042` as `How urgent is it?`, and its Jira name is `Urgency`
- **WHEN** the user runs `af jira request create --service-desk 4 --request-type 25 --summary "X" --field Urgency=High`
- **THEN** `requestFieldValues.customfield_10042` is set

#### Scenario: Unknown field name

- **WHEN** the user runs `af jira request create --service-desk 4 --request-type 25 --summary "X" --field Color=red`
- **THEN** an error naming `Color` and listing the fields of the request type is printed
- **AND** the exit code is 1
- **AND** no request is created

### Requirement: Jira request field values

A `--field` value SHALL be encoded by the field's schema as the custom field codec does. For an option or priority field with valid values, the value SHALL be matched against their labels and values ignoring case and sent as `{ "id": … }`; no match SHALL be an error listing the valid labels. A multi-line text field SHALL be sent as ADF. `--field-json '<json>'` SHALL be merged into `requestFieldValues` last, unresolved.

#### Scenario: Field by portal name with a valid value

- **GIVEN** request type 25 has a required field `customfield_10041` named `Impact` with valid values `High` (`10100`) and `Low` (`10101`)
- **WHEN** the user runs `af jira request create --service-desk 4 --request-type 25 --summary "X" --field Impact=high`
- **THEN** `requestFieldValues.customfield_10041` is `{ "id": "10100" }`

#### Scenario: Value outside the valid values

- **WHEN** the user runs the same command with `--field Impact=Huge`
- **THEN** an error naming `Huge` and listing `High, Low` is printed
- **AND** the exit code is 1
- **AND** no request is created

#### Scenario: Raw JSON for a complex field

- **WHEN** the user runs `af jira request create --service-desk 4 --request-type 25 --summary "X" --field-json '{"customfield_10050":{"id":"1","child":{"id":"2"}}}'`
- **THEN** `requestFieldValues.customfield_10050` is that object

### Requirement: Jira request required-field hint

`af jira request create` SHALL NOT refuse a request for a missing required field itself. When Jira answers the create with HTTP 400, the error SHALL also name the required fields of the request type that were not given.

#### Scenario: Jira rejects a request with a required field missing

- **GIVEN** request type 25 requires `Impact`
- **WHEN** the user runs `af jira request create --service-desk 4 --request-type 25 --summary "X"` and Jira answers 400
- **THEN** Jira's error message is printed
- **AND** a line names `Impact` as a required field that was not given
- **AND** the exit code is 1

### Requirement: Jira request type discovery

`af jira request types <service-desk>` SHALL list every request type of the service desk, over all pages of the API's list, with each type's ID, name and description. `af jira request fields <service-desk> <request-type>` SHALL list the fields of a request type: ID, name, type, whether it is required, and its valid values. With `--json` both SHALL print the values as the API returned them.

#### Scenario: List request types

- **WHEN** the user runs `af jira request types SD`
- **THEN** a table with the ID, name and description of each request type is printed

#### Scenario: Request types span several pages

- **GIVEN** the first page answers `isLastPage: false`
- **WHEN** the user runs `af jira request types 4`
- **THEN** the next page is requested with `start` advanced by the number of values received
- **AND** the types of all pages are listed

#### Scenario: List the fields of a request type

- **WHEN** the user runs `af jira request fields SD "Report an incident"`
- **THEN** a table is printed with one row per field: ID, name, type, required, valid values

#### Scenario: Missing arguments

- **WHEN** the user runs `af jira request fields SD`
- **THEN** an error with the usage is printed
- **AND** the exit code is 1

#### Scenario: Unknown action

- **WHEN** the user runs `af jira request rename`
- **THEN** an error naming the actions `create`, `types` and `fields` is printed
- **AND** the exit code is 1

### Requirement: Strict option checking on Jira request commands

`af jira request create` SHALL accept only `--service-desk`, `--request-type`, `--summary`, `--description`, `--description-file`, `--field`, `--field-json` and `--json`, and no argument after the action. `request types` SHALL accept only `--json` and one argument, `request fields` only `--json` and two. An unknown option or an extra argument SHALL be reported as the prose commands report them, with exit code 1, before any request is sent.

#### Scenario: A mistyped option is rejected with a suggestion

- **WHEN** the user runs `af jira request create --service-desk 4 --request-typ 25 --summary "X"`
- **THEN** an error naming `--request-typ` and suggesting `--request-type` is printed
- **AND** the exit code is 1
- **AND** no request is sent

#### Scenario: An unquoted summary is rejected

- **WHEN** the user runs `af jira request create --service-desk 4 --request-type 25 --summary VPN down`
- **THEN** an error naming `down` as an unexpected argument is printed
- **AND** the exit code is 1

### Requirement: Jira request help

The Jira reference (`af jira --help`, `af help jira`) SHALL document the `request` subcommand with its `create`, `types` and `fields` actions, the options of `request create`, and that `af jira create` in a service desk project creates an issue without a request type.

#### Scenario: Help documents request

- **WHEN** the user runs `af jira --help`
- **THEN** the output documents `request create`, `request types` and `request fields`
- **AND** it documents `--service-desk` and `--request-type`
