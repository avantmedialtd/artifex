## ADDED Requirements

### Requirement: Pipeline schedules

The CLI SHALL list, delete, enable and disable the pipeline schedules of the resolved repository through `…/pipelines_config/schedules`, with `af bitbucket pipeline schedule <list|delete|enable|disable>`. Each action SHALL reject unknown options and extra positional arguments, and SHALL print the raw API response with `--json`. A schedule UUID SHALL be accepted with or without braces, and SHALL be sent brace-wrapped and percent-encoded.

#### Scenario: List schedules

- **WHEN** the user runs `af bitbucket pipeline schedule list`
- **THEN** every schedule of the repository is fetched
- **AND** each is rendered with its UUID, enabled state, branch, pipeline and cron pattern

#### Scenario: Disable a schedule

- **WHEN** the user runs `af bitbucket pipeline schedule disable 3f163714-7dab-438e-80fa-b080fc239476`
- **THEN** a PUT with the body `{ "enabled": false }` is made to `…/pipelines_config/schedules/%7B3f163714-7dab-438e-80fa-b080fc239476%7D`

#### Scenario: Delete a schedule

- **WHEN** the user runs `af bitbucket pipeline schedule delete {uuid}`
- **THEN** a DELETE is made for that schedule
- **AND** a confirmation naming the UUID is printed

#### Scenario: Unknown option

- **WHEN** the user runs `af bitbucket pipeline schedule list --bogus`
- **THEN** an error names `--bogus` and lists the accepted options
- **AND** no request is sent

### Requirement: Pipeline schedule creation

The CLI SHALL create an enabled schedule with `af bitbucket pipeline schedule create`, which requires `--branch`, `--cron`, and exactly one of `--custom NAME` and `--selector TYPE[:PATTERN]`. `--cron` SHALL be a pattern of 7 whitespace-separated fields. Any other pattern SHALL be an error, and no request SHALL be sent. The CLI SHALL NOT convert a 5-field pattern.

#### Scenario: Create a schedule for a custom pipeline

- **WHEN** the user runs `af bitbucket pipeline schedule create --branch main --custom nightly --cron "0 0 2 * * ? *"`
- **THEN** a POST is made with `cron_pattern` `0 0 2 * * ? *`, `enabled` true, and a branch target `main` whose selector is `{ type: "custom", pattern: "nightly" }`
- **AND** the created schedule is printed

#### Scenario: Create a schedule for the default pipeline

- **WHEN** the user runs `af bitbucket pipeline schedule create --branch main --selector default --cron "0 0 2 * * ? *"`
- **THEN** the POST's target selector is `{ type: "default" }`

#### Scenario: Five-field cron pattern

- **WHEN** the user runs `af bitbucket pipeline schedule create --branch main --custom nightly --cron "0 2 * * *"`
- **THEN** an error says that `--cron` takes a 7-field pattern and suggests `0 0 2 * * ? *`
- **AND** no request is sent
- **AND** the exit code is 1

#### Scenario: No pipeline named

- **WHEN** the user runs `af bitbucket pipeline schedule create --branch main --cron "0 0 2 * * ? *"`
- **THEN** an error asks for `--custom NAME` or `--selector TYPE[:PATTERN]`
- **AND** no request is sent

#### Scenario: Unknown selector type

- **WHEN** the user runs `af bitbucket pipeline schedule create --branch main --selector nope --cron "0 0 2 * * ? *"`
- **THEN** an error lists the selector types `branches`, `tags`, `bookmarks`, `default` and `custom`
- **AND** no request is sent
