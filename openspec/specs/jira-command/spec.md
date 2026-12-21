# jira-command Specification

## Purpose
TBD - created by archiving change integrate-jira-cli. Update Purpose after archive.

## Requirements

### Requirement: Jira command routing

The CLI SHALL route `af jira <subcommand>` to appropriate Jira handlers.

#### Scenario: Jira command with subcommand

- **GIVEN** the user runs `af jira get PROJ-123`
- **WHEN** the router processes the command
- **THEN** it delegates to the jira command handler
- **AND** passes `get` as the subcommand and `PROJ-123` as an argument

#### Scenario: Jira command without subcommand shows help

- **GIVEN** the user runs `af jira`
- **WHEN** the router processes the command
- **THEN** it displays jira-specific help information

### Requirement: Jira issue operations

The CLI SHALL support core issue operations via subcommands.

#### Scenario: Get issue details

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira get PROJ-123`
- **THEN** the issue details are displayed in markdown format

#### Scenario: List project issues

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira list PROJ`
- **THEN** issues from the project are displayed as a table

#### Scenario: Search with JQL

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira search "assignee = currentUser()"`
- **THEN** matching issues are displayed

#### Scenario: Create issue

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira create --project PROJ --type Bug --summary "Title"`
- **THEN** a new issue is created and the key is displayed

#### Scenario: Update issue

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira update PROJ-123 --summary "New title"`
- **THEN** the issue is updated

#### Scenario: Delete issue

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira delete PROJ-123`
- **THEN** the issue is deleted

### Requirement: Jira comment operations

The CLI SHALL support comment operations on issues.

#### Scenario: List comments

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment PROJ-123`
- **THEN** comments on the issue are displayed

#### Scenario: Add comment

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment PROJ-123 --add "Comment text"`
- **THEN** the comment is added to the issue

### Requirement: Jira workflow operations

The CLI SHALL support workflow transition operations, including transitions that present a screen. `af jira transition` SHALL accept `--resolution <name>`, `--comment <text>`, and repeatable `--field <name>=<value>`, and SHALL send those in the `fields` and `update` properties of `POST /rest/api/3/issue/{key}/transitions` alongside the transition id. A comment SHALL be sent as ADF in `update.comment`. A given field SHALL appear in either `fields` or `update`, never both. `af jira transitions` SHALL support screen discovery via `?expand=transitions.fields`, reporting for each transition whether it has a screen and which fields are required. The CLI SHALL NOT leave an issue resolved without a resolution when the target transition has a resolution screen.

#### Scenario: List available transitions

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira transitions PROJ-123`
- **THEN** available status transitions are displayed

#### Scenario: Transition issue status

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira transition PROJ-123 --to "In Progress"`
- **THEN** the issue status is changed

#### Scenario: Transition with resolution sets the Resolution field

- **GIVEN** valid Jira credentials in environment
- **AND** the `Done` transition on `PROJ-123` presents a resolution screen
- **WHEN** the user runs `af jira transition PROJ-123 --to Done --resolution "Fixed"`
- **THEN** the transition request includes the resolution in its `fields`
- **AND** the issue ends up in `Done` with the Resolution set to `Fixed`

#### Scenario: Comment supplied on transition

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira transition PROJ-123 --to "In Review" --comment "Ready for QA"`
- **THEN** the transition request carries the comment as ADF under `update.comment`

#### Scenario: Discover that a transition requires a screen

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira transitions PROJ-123`
- **THEN** the output marks transitions that present a screen
- **AND** lists the fields each screened transition requires

### Requirement: Jira assignment operations

The CLI SHALL support issue assignment operations.

#### Scenario: Assign issue to user

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira assign PROJ-123 --to user@example.com`
- **THEN** the issue is assigned to the specified user

#### Scenario: Unassign issue

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira assign PROJ-123 --to none`
- **THEN** the issue is unassigned

### Requirement: Jira project information

The CLI SHALL support project discovery operations.

#### Scenario: List projects

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira projects`
- **THEN** available projects are displayed

#### Scenario: List issue types

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira types PROJ`
- **THEN** issue types for the project are displayed

### Requirement: Jira file attachments

The CLI SHALL support attaching files to issues.

#### Scenario: Attach file to issue

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira attach PROJ-123 ./file.pdf`
- **THEN** the file is attached to the issue

### Requirement: JSON output option

The CLI SHALL support JSON output for programmatic use.

#### Scenario: JSON output for issue

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira get PROJ-123 --json`
- **THEN** the issue is output as JSON instead of markdown

### Requirement: Lazy credential validation

The CLI SHALL validate Atlassian credentials only when jira commands are executed. Credentials are read from `ATLASSIAN_*` environment variables with fallback to legacy `JIRA_*` variables.

#### Scenario: Missing credentials with jira command

- **GIVEN** neither Atlassian nor Jira credentials are set in environment
- **WHEN** the user runs `af jira projects`
- **THEN** an error is displayed indicating missing configuration
- **AND** the error lists both `ATLASSIAN_*` and legacy `JIRA_*` variable names
- **AND** the CLI exits with code 1

#### Scenario: Missing credentials with other commands

- **GIVEN** Atlassian credentials are not set in environment
- **WHEN** the user runs `af help`
- **THEN** the command succeeds without error
- **AND** no credential-related errors are displayed

### Requirement: Help documentation

The CLI SHALL include jira commands in help output. `af help jira`, `af jira --help`, `af jira -h`, `af jira help` and `af jira` with no arguments SHALL all print the same full Jira reference.

#### Scenario: General help includes jira

- **GIVEN** the user runs `af help`
- **THEN** jira commands are listed in the available commands

#### Scenario: Jira-specific help

- **GIVEN** the user runs `af help jira`
- **THEN** detailed jira command help is displayed
- **AND** all subcommands and options are documented
- **AND** the `--estimate` and `--remaining` options are documented for create and update commands
- **AND** the version management commands are documented (versions, version, version-create, version-update, version-delete)
- **AND** the `--fix-version` and `--affected-version` options are documented for create and update commands
- **AND** the `link`, `unlink`, and `remote-link` subcommands are documented
- **AND** the `--type` option is documented for the link command
- **AND** the `--from` option is documented for the unlink command
- **AND** the `--url`, `--title`, and `--remove` options are documented for the remote-link command
- **AND** the `fields` subcommand is documented with `--project`, `--type`, `--refresh`, `--verbose`, and `--json` options
- **AND** the `--field` and `--field-json` options are documented for create and update commands, including that an empty value clears the field
- **AND** the `--show-field` option is documented for list and search commands
- **AND** the `comment` subcommand is documented with `--body`, `--body-file`, the `--add` alias, `--visibility`, `--internal` and `--public`, and with its `edit` and `delete` actions
- **AND** every prose flag is documented next to its `-file` twin, which takes a path or `-` for standard input: `--body` / `--body-file`, `--description` / `--description-file` and `--comment` / `--comment-file`
- **AND** the help says what each prose flag's text becomes: markdown converted to ADF for comments, issue descriptions, transition comments and worklog comments; text sent as typed, which Jira Service Management renders as wiki markup rather than markdown, for `comment --internal` and `--public`; plain text for version descriptions
- **AND** the help explains that `\n` inside a quoted argument is not a newline, and shows a multi-line example that feeds a quoted heredoc to `--body-file -`

#### Scenario: Jira help flag prints the full reference

- **WHEN** the user runs `af jira --help`
- **THEN** the output is identical to the output of `af help jira`
- **AND** it documents the `comment` subcommand

#### Scenario: Multi-line example can be copied as printed

- **WHEN** the user runs `af help jira`
- **THEN** the output contains these consecutive lines, each starting in the first column: `af jira comment PROJ-123 --body-file - <<'AF_BODY'`, `## Summary`, an empty line, `- First point` and `AF_BODY`

<!-- cspell:words descripton Dont -->

### Requirement: Jira time tracking display

The CLI SHALL display time tracking information when viewing issues.

#### Scenario: Get issue with estimation

- **GIVEN** valid Jira credentials in environment
- **AND** issue PROJ-123 has time tracking configured
- **WHEN** the user runs `af jira get PROJ-123`
- **THEN** the output includes Original Estimate, Remaining Estimate, and Time Spent fields
- **AND** values display in human-readable format (e.g., "2h 30m")

#### Scenario: Get issue without estimation

- **GIVEN** valid Jira credentials in environment
- **AND** issue PROJ-123 has no time tracking configured
- **WHEN** the user runs `af jira get PROJ-123`
- **THEN** the output omits the estimation fields

#### Scenario: List issues with estimation column

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira list PROJ`
- **THEN** the table includes an Estimate column showing remaining estimate
- **AND** issues without estimates show "-" in the column

### Requirement: Jira time tracking on create

The CLI SHALL support setting initial time estimates when creating issues.

#### Scenario: Create issue with estimate

- **GIVEN** valid Jira credentials in environment
- **AND** time tracking is enabled for the project
- **WHEN** the user runs `af jira create --project PROJ --type Task --summary "Title" --estimate "4h"`
- **THEN** the issue is created with originalEstimate set to "4h"

#### Scenario: Create issue without estimate

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira create --project PROJ --type Task --summary "Title"`
- **THEN** the issue is created without time tracking values

### Requirement: Jira time tracking updates

The CLI SHALL support updating time tracking fields on existing issues.

#### Scenario: Update original estimate

- **GIVEN** valid Jira credentials in environment
- **AND** issue PROJ-123 exists
- **WHEN** the user runs `af jira update PROJ-123 --estimate "8h"`
- **THEN** the issue originalEstimate is updated to "8h"

#### Scenario: Update remaining estimate

- **GIVEN** valid Jira credentials in environment
- **AND** issue PROJ-123 exists
- **WHEN** the user runs `af jira update PROJ-123 --remaining "2h"`
- **THEN** the issue remainingEstimate is updated to "2h"

#### Scenario: Update both estimates

- **GIVEN** valid Jira credentials in environment
- **AND** issue PROJ-123 exists
- **WHEN** the user runs `af jira update PROJ-123 --estimate "8h" --remaining "4h"`
- **THEN** the issue originalEstimate is updated to "8h"
- **AND** the issue remainingEstimate is updated to "4h"

### Requirement: Jira version listing

The CLI SHALL support listing project versions (releases).

#### Scenario: List project versions

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira versions PROJ`
- **THEN** all versions for the project are displayed in a table
- **AND** the table shows version name, status (released/unreleased), release date, and description

#### Scenario: List versions as JSON

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira versions PROJ --json`
- **THEN** the versions are output as JSON array

#### Scenario: Project has no versions

- **GIVEN** valid Jira credentials in environment
- **AND** project PROJ has no versions configured
- **WHEN** the user runs `af jira versions PROJ`
- **THEN** a message indicates no versions found

### Requirement: Jira version details

The CLI SHALL support viewing detailed version information.

#### Scenario: Get version details by ID

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira version 12345`
- **THEN** the version details are displayed in markdown format
- **AND** the output includes name, description, release status, start date, and release date

#### Scenario: Get version as JSON

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira version 12345 --json`
- **THEN** the version is output as JSON

### Requirement: Jira version creation

The CLI SHALL support creating new project versions.

#### Scenario: Create version with required fields

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira version-create --project PROJ --name "v1.0.0"`
- **THEN** a new version is created in the project
- **AND** the version ID is displayed

#### Scenario: Create version with all options

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira version-create --project PROJ --name "v2.0.0" --description "Major release" --start-date 2024-01-01 --release-date 2024-06-01 --released`
- **THEN** a new version is created with all specified properties

#### Scenario: Create version missing required fields

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira version-create --project PROJ`
- **THEN** an error is displayed indicating --name is required
- **AND** the CLI exits with code 1

### Requirement: Jira version updates

The CLI SHALL support updating existing versions.

#### Scenario: Update version name

- **GIVEN** valid Jira credentials in environment
- **AND** version 12345 exists
- **WHEN** the user runs `af jira version-update 12345 --name "v1.0.1"`
- **THEN** the version name is updated

#### Scenario: Mark version as released

- **GIVEN** valid Jira credentials in environment
- **AND** version 12345 exists and is unreleased
- **WHEN** the user runs `af jira version-update 12345 --released`
- **THEN** the version is marked as released

#### Scenario: Mark version as unreleased

- **GIVEN** valid Jira credentials in environment
- **AND** version 12345 exists and is released
- **WHEN** the user runs `af jira version-update 12345 --unreleased`
- **THEN** the version is marked as unreleased

#### Scenario: Update version release date

- **GIVEN** valid Jira credentials in environment
- **AND** version 12345 exists
- **WHEN** the user runs `af jira version-update 12345 --release-date 2024-12-01`
- **THEN** the version release date is updated

### Requirement: Jira version deletion

The CLI SHALL support deleting versions.

#### Scenario: Delete version

- **GIVEN** valid Jira credentials in environment
- **AND** version 12345 exists
- **WHEN** the user runs `af jira version-delete 12345`
- **THEN** the version is deleted

#### Scenario: Delete version with move options

- **GIVEN** valid Jira credentials in environment
- **AND** version 12345 exists with associated issues
- **WHEN** the user runs `af jira version-delete 12345 --move-fix-issues-to 67890 --move-affected-issues-to 67890`
- **THEN** the version is deleted
- **AND** fix version issues are moved to version 67890
- **AND** affected version issues are moved to version 67890

### Requirement: Jira issue fix versions

The CLI SHALL support setting fix versions on issues.

#### Scenario: Create issue with fix version

- **GIVEN** valid Jira credentials in environment
- **AND** version "v1.0.0" exists in project PROJ
- **WHEN** the user runs `af jira create --project PROJ --type Bug --summary "Fix bug" --fix-version "v1.0.0"`
- **THEN** the issue is created with fixVersions set to ["v1.0.0"]

#### Scenario: Create issue with multiple fix versions

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira create --project PROJ --type Bug --summary "Fix bug" --fix-version "v1.0.0,v1.1.0"`
- **THEN** the issue is created with fixVersions set to ["v1.0.0", "v1.1.0"]

#### Scenario: Update issue fix versions

- **GIVEN** valid Jira credentials in environment
- **AND** issue PROJ-123 exists
- **WHEN** the user runs `af jira update PROJ-123 --fix-version "v2.0.0"`
- **THEN** the issue fixVersions is updated to ["v2.0.0"]

#### Scenario: Clear issue fix versions

- **GIVEN** valid Jira credentials in environment
- **AND** issue PROJ-123 has fix versions set
- **WHEN** the user runs `af jira update PROJ-123 --fix-version ""`
- **THEN** the issue fixVersions is cleared

### Requirement: Jira issue affected versions

The CLI SHALL support setting affected versions on issues.

#### Scenario: Create issue with affected version

- **GIVEN** valid Jira credentials in environment
- **AND** version "v0.9.0" exists in project PROJ
- **WHEN** the user runs `af jira create --project PROJ --type Bug --summary "Bug found" --affected-version "v0.9.0"`
- **THEN** the issue is created with affectedVersions set to ["v0.9.0"]

#### Scenario: Update issue affected versions

- **GIVEN** valid Jira credentials in environment
- **AND** issue PROJ-123 exists
- **WHEN** the user runs `af jira update PROJ-123 --affected-version "v0.8.0,v0.9.0"`
- **THEN** the issue affectedVersions is updated to ["v0.8.0", "v0.9.0"]

### Requirement: Jira version display in issues

The CLI SHALL display version information when viewing issues.

#### Scenario: Get issue with fix versions

- **GIVEN** valid Jira credentials in environment
- **AND** issue PROJ-123 has fixVersions set to ["v1.0.0", "v1.1.0"]
- **WHEN** the user runs `af jira get PROJ-123`
- **THEN** the output includes "Fix Versions: v1.0.0, v1.1.0"

#### Scenario: Get issue with affected versions

- **GIVEN** valid Jira credentials in environment
- **AND** issue PROJ-123 has affectedVersions set to ["v0.9.0"]
- **WHEN** the user runs `af jira get PROJ-123`
- **THEN** the output includes "Affected Versions: v0.9.0"

#### Scenario: Get issue without versions

- **GIVEN** valid Jira credentials in environment
- **AND** issue PROJ-123 has no fix or affected versions
- **WHEN** the user runs `af jira get PROJ-123`
- **THEN** the version fields are omitted from output

### Requirement: Jira issue move across project or type

The CLI SHALL provide `af jira move <key> --to-project <key> [--type <name>]` that moves an issue to a different project and/or issue type using the asynchronous bulk move endpoint `POST /rest/api/3/bulk/issues/move`. The CLI SHALL poll `GET /rest/api/3/bulk/queue/{taskId}` until the task reaches a terminal state and SHALL report success or the raw task status. The CLI SHALL set or auto-suggest the target status mapping (e.g. `inferStatusDefaults`) rather than require the user to hand-build it.

#### Scenario: Move an issue to another project

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira move PROJ-123 --to-project NEWPROJ --type Story`
- **THEN** the CLI submits a bulk move request and receives a task id
- **AND** polls the task until it completes
- **AND** reports that the issue now lives in `NEWPROJ` as a `Story`

#### Scenario: Cross-workflow move infers status defaults

- **GIVEN** the source and target projects use different workflows
- **WHEN** the user runs `af jira move PROJ-123 --to-project NEWPROJ`
- **THEN** the move request sets `inferStatusDefaults` (or an explicit status mapping)
- **AND** the issue lands in a valid status in the target workflow

### Requirement: Jira worklog operations

The CLI SHALL support worklog management via `af jira worklog add/list/update/delete`. `add` SHALL accept time spent and an optional comment rendered as ADF. `list` SHALL display existing worklogs for an issue. `update` and `delete` SHALL operate on an individual worklog by id.

#### Scenario: Add a worklog with a comment

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira worklog add PROJ-123 --time 2h --comment "Investigated root cause"`
- **THEN** a worklog of 2h is recorded on the issue
- **AND** the comment is stored as ADF

#### Scenario: List worklogs

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira worklog list PROJ-123`
- **THEN** the issue's worklogs are displayed

#### Scenario: Delete a worklog

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira worklog delete PROJ-123 <worklog-id>`
- **THEN** the identified worklog is removed from the issue

### Requirement: Jira comment editing and deletion

The CLI SHALL extend comment operations beyond add and list to include `af jira comment edit` and `af jira comment delete`, and SHALL accept a `--visibility <role-or-group>` option when adding or editing a comment to restrict who can see it. Editing SHALL replace the comment body (rendered as ADF). Deleting SHALL remove the comment by id.

#### Scenario: Edit a comment body

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment edit PROJ-123 <comment-id> --body "Updated text"`
- **THEN** the comment body is replaced with the new ADF content

#### Scenario: Delete a comment

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment delete PROJ-123 <comment-id>`
- **THEN** the identified comment is removed from the issue

#### Scenario: Add a restricted-visibility comment

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment PROJ-123 --add "Internal note" --visibility "Administrators"`
- **THEN** the comment is created restricted to the `Administrators` role

### Requirement: Jira issue reparenting

The CLI SHALL allow setting an issue's parent via `af jira update <key> --parent <parent-key>`, sending `{ fields: { parent: { key } } }` to `PUT /rest/api/3/issue/{key}`. The CLI SHALL also offer `--clear-parent` to detach a parent; this clearing behavior SHALL be treated as provisional until empirically verified across project types.

#### Scenario: Set an issue's parent

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira update PROJ-123 --parent PROJ-5`
- **THEN** the update request sets `fields.parent.key` to `PROJ-5`
- **AND** `PROJ-123` becomes a child of `PROJ-5`

#### Scenario: Clear an issue's parent

- **GIVEN** valid Jira credentials in environment
- **AND** `PROJ-123` currently has a parent
- **WHEN** the user runs `af jira update PROJ-123 --clear-parent`
- **THEN** the CLI attempts to detach the parent
- **AND** treats the operation as provisional given the undocumented clearing behavior

### Requirement: Jira bulk operations over JQL

The CLI SHALL provide `af jira bulk <edit|transition|delete> --jql "<query>"` that selects issues by JQL and applies the operation through the asynchronous bulk endpoints, reusing the task-poller. The CLI SHALL respect the bulk limits (max 1,000 issues per request; at most 5 concurrent tasks) by chunking and serializing large selections. Bulk transition SHALL only perform transitions that require no field input, and SHALL refuse field-requiring transitions with a clear error.

#### Scenario: Bulk transition over a JQL selection

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira bulk transition --jql "project = PROJ AND status = 'To Do'" --to "In Progress"`
- **THEN** the CLI submits a bulk transition task for the matching issues
- **AND** polls the task until it completes

#### Scenario: Large selection is chunked and serialized

- **GIVEN** a JQL query matching more than 1,000 issues
- **WHEN** the user runs `af jira bulk delete --jql "<query>"`
- **THEN** the CLI splits the selection into chunks of at most 1,000 issues
- **AND** runs no more than the allowed number of concurrent bulk tasks

#### Scenario: Bulk transition refuses a field-requiring transition

- **GIVEN** the target transition presents a screen requiring fields
- **WHEN** the user runs `af jira bulk transition --jql "<query>" --to Done`
- **THEN** the CLI refuses the operation with an error
- **AND** directs the user to the single-issue `af jira transition` command

### Requirement: Jira edit metadata discovery

The CLI SHALL provide `af jira editmeta <key>` that reports the fields editable on an issue and their allowed values, paralleling the existing createmeta-backed `af jira fields`. This makes `af jira update` field-aware before a mutation is attempted.

#### Scenario: Report editable fields for an issue

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira editmeta PROJ-123`
- **THEN** the output lists the fields that can be edited on the issue
- **AND** shows allowed values for fields that constrain them

### Requirement: Jira backlog ranking

The CLI SHALL provide `af jira rank <key> --above <key2>` and `af jira rank <key> --below <key2>` that reorder issues in the backlog via `PUT /rest/agile/1.0/issue/rank` on the Agile API. The CLI SHALL respect the Agile rank limit of 50 issues per request.

#### Scenario: Rank an issue above another

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira rank PROJ-123 --above PROJ-99`
- **THEN** the rank request places `PROJ-123` before `PROJ-99`

#### Scenario: Rank an issue below another

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira rank PROJ-123 --below PROJ-99`
- **THEN** the rank request places `PROJ-123` after `PROJ-99`

### Requirement: Jira sprint and board operations

The CLI SHALL provide Agile-native sprint and board operations: `af jira sprint add <key> --sprint <id>` to move an issue into an open or active sprint, `af jira sprint remove <key>` to move an issue back to the backlog, `af jira boards` to list boards, and `af jira sprints --board <id>` to list a board's sprints. These SHALL use the `/rest/agile/1.0` endpoints and SHALL coordinate with the `pm` skill rather than duplicate its planning logic.

#### Scenario: Move an issue into a sprint

- **GIVEN** valid Jira credentials in environment
- **AND** sprint `42` is open or active
- **WHEN** the user runs `af jira sprint add PROJ-123 --sprint 42`
- **THEN** the issue is added to sprint `42`

#### Scenario: Move an issue to the backlog

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira sprint remove PROJ-123`
- **THEN** the issue is moved to the backlog

#### Scenario: List boards

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira boards`
- **THEN** the available boards are displayed

#### Scenario: List sprints for a board

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira sprints --board 7`
- **THEN** the sprints belonging to board `7` are displayed

### Requirement: Jira watchers and votes

The CLI SHALL provide `af jira watch <key>` and `af jira unwatch <key>` to add and remove the current user as a watcher, and `af jira vote <key>` to vote on an issue, using the `/rest/api/3` watchers and votes endpoints.

#### Scenario: Watch an issue

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira watch PROJ-123`
- **THEN** the current user is added as a watcher of the issue

#### Scenario: Unwatch an issue

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira unwatch PROJ-123`
- **THEN** the current user is removed from the issue's watchers

#### Scenario: Vote on an issue

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira vote PROJ-123`
- **THEN** the current user's vote is recorded on the issue

### Requirement: Jira comment body from a flag, a file or stdin

`af jira comment <issue-key>` SHALL add a comment when it is given `--body <text>`, `--body-file <path>` or `--body-file -`, and SHALL accept `--add <text>` as an alias of `--body`. When none of these flags is given, it SHALL list the issue's comments. `af jira comment edit <issue-key> <comment-id>` SHALL take the new body from the same flags, including the `--add` alias, and SHALL fail when none of them is given.

Giving `--add` together with `--body`, or `--add` together with `--body-file`, SHALL be an error. An inline body that is empty or only whitespace SHALL be an error when adding and when editing; the CLI SHALL NOT list the comments or send a request instead.

The body SHALL be converted from markdown to ADF. With `--internal` or `--public`, the body SHALL instead be sent as typed to the Jira Service Management request comment API, which renders it as Jira wiki markup.

#### Scenario: Add a comment with --body

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment PROJ-123 --body "Looks good"`
- **THEN** a comment whose ADF body holds the text `Looks good` is added to the issue

#### Scenario: Add a multi-line comment from a quoted heredoc

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment PROJ-123 --body-file - <<'AF_BODY'`, followed by the lines `## Summary`, an empty line, `- First point` and `AF_BODY`
- **THEN** the comment's ADF body is a level-2 heading `Summary` followed by a bullet list with the item `First point`

#### Scenario: Add a comment from a file

- **GIVEN** valid Jira credentials in environment
- **AND** a markdown file `note.md`
- **WHEN** the user runs `af jira comment PROJ-123 --body-file note.md`
- **THEN** a comment whose ADF body is converted from the content of `note.md` is added

#### Scenario: --add is an alias of --body

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment PROJ-123 --add "Comment text"`
- **THEN** the comment is added exactly as with `--body "Comment text"`

#### Scenario: --add together with --body is rejected

- **WHEN** the user runs `af jira comment PROJ-123 --add "a" --body "b"`
- **THEN** an error naming `--add` and `--body` is printed
- **AND** the exit code is 1
- **AND** no comment is posted

#### Scenario: Empty inline body is rejected

- **WHEN** the user runs `af jira comment PROJ-123 --add ""`
- **THEN** an error naming `--add` and saying that it is empty is printed
- **AND** the exit code is 1
- **AND** the comments are not listed and no comment is posted

#### Scenario: Without a body flag the comments are listed

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment PROJ-123`
- **THEN** the issue's comments are listed

#### Scenario: Edit a comment from stdin

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment edit PROJ-123 10042 --body-file -` with markdown on standard input
- **THEN** comment 10042 is replaced with the ADF converted from standard input

#### Scenario: Edit accepts --add

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment edit PROJ-123 10042 --add "Updated text"`
- **THEN** comment 10042 is replaced with ADF holding the text `Updated text`

#### Scenario: Edit without a body fails

- **WHEN** the user runs `af jira comment edit PROJ-123 10042`
- **THEN** an error naming `--body` and `--body-file` is printed
- **AND** the exit code is 1
- **AND** no request is sent

#### Scenario: JSM internal note from a file is sent as typed

- **GIVEN** valid Jira credentials in environment
- **AND** a file `note.txt`
- **WHEN** the user runs `af jira comment PROJ-123 --internal --body-file note.txt`
- **THEN** a request is sent to `POST /rest/servicedeskapi/request/PROJ-123/comment`
- **AND** its `body` is the content of `note.txt`, not converted to ADF
- **AND** its `public` field is `false`

### Requirement: Jira issue description from a file or stdin

`af jira create` and `af jira update` SHALL accept `--description-file <path>` and `--description-file -` as the file twin of `--description`. The text SHALL be converted from markdown to ADF for the issue's `description` field. An inline `--description ""` SHALL keep its current meaning: `create` sets no description, and `update` clears the description.

#### Scenario: Create an issue with a description from stdin

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira create --project PROJ --type Task --summary "Title" --description-file -` with markdown on standard input
- **THEN** the create request's `fields.description` is the ADF converted from standard input

#### Scenario: Update a description from a file

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira update PROJ-123 --description-file desc.md` with no other option
- **THEN** the update request's `fields.description` is the ADF converted from `desc.md`

#### Scenario: Empty inline description clears it on update

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira update PROJ-123 --description ""`
- **THEN** the update request sets `fields.description` to `null`

### Requirement: Jira transition and worklog comments from a file or stdin

`af jira transition`, `af jira worklog add` and `af jira worklog update` SHALL accept `--comment-file <path>` and `--comment-file -` as the file twin of `--comment`. The comment SHALL be converted from markdown to ADF. For a transition it goes in `update.comment`; for a worklog it is the worklog's `comment`. An inline `--comment ""` SHALL keep its current meaning: `transition` and `worklog add` send no comment, and `worklog update` sends an empty comment, which clears the existing one.

#### Scenario: Transition comment from stdin

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira transition PROJ-123 --to Done --resolution Fixed --comment-file -` with markdown on standard input
- **THEN** the transition request carries the ADF converted from standard input under `update.comment`

#### Scenario: Worklog comment from a file

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira worklog add PROJ-123 --time 2h --comment-file log.md`
- **THEN** a worklog of 2h is recorded
- **AND** its comment is the ADF converted from `log.md`

#### Scenario: Worklog update comment from stdin

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira worklog update PROJ-123 10100 --comment-file -` with markdown on standard input
- **THEN** the worklog update request's `comment` is the ADF converted from standard input

#### Scenario: Empty inline transition comment sends no comment

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira transition PROJ-123 --to Done --comment ""`
- **THEN** the transition request has no `update` property

### Requirement: Jira version description from a file or stdin

`af jira version-create` and `af jira version-update` SHALL accept `--description-file <path>` and `--description-file -` as the file twin of `--description`. A version description is plain text: the CLI SHALL send it as typed, without markdown or ADF conversion. An inline `--description ""` SHALL keep its current meaning: `version-create` sets no description, and `version-update` clears the description.

#### Scenario: Version description from a file

- **GIVEN** valid Jira credentials in environment
- **AND** a file `notes.txt`
- **WHEN** the user runs `af jira version-create --project PROJ --name "v1.0.0" --description-file notes.txt`
- **THEN** the create request's `description` is the content of `notes.txt` as a plain string

#### Scenario: Version description from stdin

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira version-update 12345 --description-file -` with text on standard input
- **THEN** the update request's `description` is the text from standard input as a plain string

#### Scenario: Empty inline version description clears it

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira version-update 12345 --description ""`
- **THEN** the update request sets `description` to the empty string

### Requirement: Strict option checking on Jira prose commands

These subcommands SHALL reject any option that the subcommand and action do not accept, and SHALL reject more positional arguments than they take:

- `af jira comment`, with every action: listing, adding, `edit` and `delete`;
- `create` and `update`;
- `transition`;
- `worklog`, with every action;
- `version-create` and `version-update`.

Either error SHALL exit with code 1 before any file or standard input is read and before any request is sent. `--json` SHALL be accepted by all of these subcommands. Other `af jira` subcommands are not covered by this requirement.

The unknown-option error SHALL name the option and the command, and SHALL list the options the command accepts. When the intent is clear, it SHALL also suggest the intended option:

- a prose flag name that another command uses maps to this command's prose flag or its `-file` twin;
- a near-miss spelling maps to the closest accepted option.

The extra-argument error SHALL name the first unexpected argument. It SHALL say that text containing spaces or apostrophes must be quoted, or passed through the `-file` flag.

#### Scenario: Another command's comment flag is rejected with a hint

- **WHEN** the user runs `af jira comment PROJ-123 --comment "Looks good"`
- **THEN** an error naming `--comment` and suggesting `--body` is printed
- **AND** the exit code is 1
- **AND** the comments are not listed and no comment is posted

#### Scenario: A misspelled option is rejected

- **WHEN** the user runs `af jira create --project PROJ --type Bug --summary "Title" --descripton "Steps"`
- **THEN** an error naming `--descripton` and suggesting `--description` is printed
- **AND** the exit code is 1
- **AND** no issue is created

#### Scenario: Another command's file flag suggests this command's twin

- **WHEN** the user runs `af jira transition PROJ-123 --to Done --body-file notes.md`
- **THEN** an error naming `--body-file` and suggesting `--comment-file` is printed
- **AND** the exit code is 1
- **AND** the issue is not transitioned

#### Scenario: An option the action does not accept

- **WHEN** the user runs `af jira comment edit PROJ-123 10042 --body "x" --internal`
- **THEN** an error naming `--internal` and `comment edit` is printed
- **AND** the exit code is 1
- **AND** no request is sent

#### Scenario: Words split off by an apostrophe are rejected

- **GIVEN** the shell splits `--add 'Don't merge until QA's done'` into the arguments `--add`, `Dont`, `merge`, `until` and `QAs done`
- **WHEN** the user runs `af jira comment PROJ-123 --add 'Don't merge until QA's done'`
- **THEN** an error naming `merge` as an unexpected argument and mentioning quoting is printed
- **AND** the exit code is 1
- **AND** no comment is posted

#### Scenario: --json is accepted

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment PROJ-123 --body "Looks good" --json`
- **THEN** the comment is added
- **AND** the result is printed as JSON

### Requirement: Jira options accept `--name=value`

The `af jira` argument parser SHALL accept `--<name>=<value>` as equivalent to `--<name> <value>` for every option that takes a value, on every subcommand. It SHALL split the argument at the first `=`, so the value MAY be empty and MAY itself contain `=`. A boolean option written with `=` SHALL be rejected with an error saying that the option takes no value.

#### Scenario: Inline body with an equals sign

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment PROJ-123 --add="Looks good" --json`
- **THEN** a comment with the text `Looks good` is added
- **AND** the result is printed as JSON

#### Scenario: Value containing an equals sign

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira update PROJ-123 --field=storyPoints=5`
- **THEN** the custom field referenced as `storyPoints` is set to `5`

#### Scenario: File twin with an equals sign reads stdin

- **GIVEN** valid Jira credentials in environment
- **WHEN** the user runs `af jira comment PROJ-123 --body-file=-` with text on standard input
- **THEN** the comment text is read from standard input

#### Scenario: Boolean option with a value is rejected

- **WHEN** the user runs `af jira get PROJ-123 --json=true`
- **THEN** an error saying that `--json` takes no value is printed
- **AND** the exit code is 1

### Requirement: Jira attachment listing

The CLI SHALL list an issue's attachments with `af jira attachments <issue-key>`, fetched with `GET /rest/api/3/issue/{key}?fields=attachment`. The output SHALL be a table headed `# Attachments on <KEY> (<n>)`, with one row per attachment showing its ID, filename, size, type, the date it was added and its author. An issue without attachments SHALL print `No attachments.` With `--json`, the CLI SHALL print the raw attachment array. Without an issue key, the CLI SHALL print a usage error and exit with code 1.

#### Scenario: List an issue's attachments

- **GIVEN** issue MR-10 has attachment 10113 `mobile-modules.png` (38,612 bytes, `image/png`) and attachment 10115 `mobile-property-settings.png`
- **WHEN** the user runs `af jira attachments MR-10`
- **THEN** a table headed `# Attachments on MR-10 (2)` is printed
- **AND** the row for 10113 shows `mobile-modules.png`, `37.7 KB`, `image/png`, the date added and the author's display name

#### Scenario: Issue without attachments

- **GIVEN** issue PROJ-1 has no attachments
- **WHEN** the user runs `af jira attachments PROJ-1`
- **THEN** `No attachments.` is printed
- **AND** the exit code is 0

#### Scenario: JSON output

- **WHEN** the user runs `af jira attachments MR-10 --json`
- **THEN** the issue's `fields.attachment` array is printed as JSON

#### Scenario: Missing issue key

- **WHEN** the user runs `af jira attachments`
- **THEN** a usage error is printed
- **AND** the exit code is 1
- **AND** no request is sent

### Requirement: Jira attachment download

The CLI SHALL download attachments with `af jira download`. A call SHALL take exactly one of:

- one issue key, matching `^[A-Za-z][A-Za-z0-9_]*-\d+$`, which selects every attachment of the issue (`GET /rest/api/3/issue/{key}?fields=attachment`);
- one or more attachment IDs, each matching `^\d+$`, which select those attachments (`GET /rest/api/3/attachment/{id}` for each). An ID given more than once SHALL be downloaded once.

An issue key together with an attachment ID, two issue keys, or an argument that matches neither form SHALL be an error that names the argument and the accepted forms. The error SHALL exit with code 1 before any request is sent.

Each file's content SHALL be fetched from `GET {base}/rest/api/3/attachment/content/{id}?redirect=false`, built from the configured base URL and the attachment ID. `--name`, `--out`, `--force` and `--json` SHALL behave as the shared requirement **Attachment download to local files** specifies. The temporary folder's name SHALL start with `af-jira-<KEY>-` (the issue key in upper case) for an issue, and with `af-jira-attachments-` for attachment IDs. When the selected issue has no attachments, the CLI SHALL print a notice on standard error, create no folder and exit with code 0. `af jira --help` SHALL document `attachments` and `download` with `--name`, `--out` and `--force`.

#### Scenario: Download every attachment of an issue

- **GIVEN** issue MR-10 has attachments `mobile-modules.png` and `mobile-property-settings.png`
- **WHEN** the user runs `af jira download MR-10`
- **THEN** a new folder whose name starts with `af-jira-MR-10-` is created in the OS temporary directory
- **AND** it contains `mobile-modules.png` and `mobile-property-settings.png` with the attachments' bytes
- **AND** the folder's absolute path and each file's absolute path are printed
- **AND** the exit code is 0

#### Scenario: Download attachments by ID

- **WHEN** the user runs `af jira download 10046 10113`
- **THEN** `GET /rest/api/3/attachment/10046` and `GET /rest/api/3/attachment/10113` are sent
- **AND** each file is fetched from `/rest/api/3/attachment/content/<id>?redirect=false` on the configured site
- **AND** the files are written to a new folder whose name starts with `af-jira-attachments-`

#### Scenario: Filter by filename

- **GIVEN** issue MR-1 has attachments `a.png`, `b.PNG` and `notes.txt`
- **WHEN** the user runs `af jira download MR-1 --name '*.png'`
- **THEN** `a.png` and `b.PNG` are downloaded
- **AND** `notes.txt` is not downloaded

#### Scenario: Issue key and attachment ID together are rejected

- **WHEN** the user runs `af jira download MR-4 10046`
- **THEN** an error naming `10046` and saying a call takes one issue key or attachment IDs, not both, is printed
- **AND** the exit code is 1
- **AND** no request is sent

#### Scenario: Unrecognized argument is rejected

- **WHEN** the user runs `af jira download screenshot.png`
- **THEN** an error naming `screenshot.png` and both accepted forms is printed
- **AND** the exit code is 1
- **AND** no request is sent

#### Scenario: Issue without attachments

- **GIVEN** issue PROJ-1 has no attachments
- **WHEN** the user runs `af jira download PROJ-1`
- **THEN** a notice that PROJ-1 has no attachments is printed on standard error
- **AND** no folder is created
- **AND** the exit code is 0

#### Scenario: Unknown attachment ID

- **GIVEN** attachment 99999999 does not exist
- **WHEN** the user runs `af jira download 10046 99999999`
- **THEN** Jira's error message for 99999999 is printed
- **AND** the exit code is 1
- **AND** no file is downloaded and no folder is created

#### Scenario: Help documents the attachment commands

- **WHEN** the user runs `af jira --help`
- **THEN** the output documents `attachments <issue-key>` and `download`, with the issue-key and attachment-ID forms
- **AND** it documents `--name`, `--out` (including `-` for standard output) and `--force`
- **AND** it names `attachments` and `download` among the subcommands that reject options they do not know

### Requirement: Attachments in Jira issue details

When an issue has attachments, `af jira get` SHALL print an `## Attachments (<n>)` section after the Remote Links section and before the Custom Fields section. The section SHALL be a table with the columns ID, Filename, Size, Type and Added, followed by a line naming `af jira download <KEY>`. When the issue has no attachments, the section SHALL be omitted. In a table cell, a `|` in a filename SHALL be written as `\|`, and control characters SHALL be displayed as `_`. The attachments SHALL come from the issue response that `get` already fetches, so no request is added. `af jira get --json` output SHALL be unchanged.

#### Scenario: Issue with attachments

- **GIVEN** issue MR-4 has attachment 10046 `image-20251217-080021.png` (26,904 bytes, `image/png`)
- **WHEN** the user runs `af jira get MR-4`
- **THEN** the output contains `## Attachments (1)` and a row with `10046`, `image-20251217-080021.png`, `26.3 KB` and `image/png`
- **AND** the section is followed by a line naming `af jira download MR-4`
- **AND** no request beyond those `get` already made is sent

#### Scenario: Issue without attachments

- **GIVEN** issue PROJ-1 has no attachments
- **WHEN** the user runs `af jira get PROJ-1`
- **THEN** the output contains no Attachments section

#### Scenario: A pipe in a filename does not break the table

- **GIVEN** issue PROJ-2 has an attachment named `a|b.txt`
- **WHEN** the user runs `af jira get PROJ-2`
- **THEN** the attachment's Filename cell reads `a\|b.txt`

#### Scenario: JSON output is unchanged

- **WHEN** the user runs `af jira get MR-4 --json`
- **THEN** the output is the issue as returned by the API, with its remote links, and its `fields.attachment` array is included unchanged

### Requirement: Strict option checking on Jira attachment commands

`af jira attachments` SHALL accept only `--json` and SHALL take one positional argument. `af jira download` SHALL accept only `--name`, `--out`, `--force` and `--json`, and SHALL take any number of positional arguments, whose forms the download requirement checks. `--force` SHALL take no value. An unknown option or an extra positional argument SHALL be reported as the prose commands report them: the error names the option or argument and the command, lists the accepted options, and suggests the intended option when the intent is clear. Either error SHALL exit with code 1 before any request is sent.

#### Scenario: A truncated option is rejected with a suggestion

- **WHEN** the user runs `af jira download MR-4 --nam '*.png'`
- **THEN** an error naming `--nam` and suggesting `--name` is printed
- **AND** the exit code is 1
- **AND** no request is sent

#### Scenario: An extra argument to attachments is rejected

- **WHEN** the user runs `af jira attachments MR-4 MR-5`
- **THEN** an error naming `MR-5` as an unexpected argument is printed
- **AND** the exit code is 1

#### Scenario: A value given to --force is rejected

- **WHEN** the user runs `af jira download MR-4 --out ./shots --force=yes`
- **THEN** an error saying `--force` does not take a value is printed
- **AND** the exit code is 1

### Requirement: Embedded media in Jira output

`af jira get` (the description and comments) and `af jira comment <issue-key>` (the comment listing) SHALL render embedded images and files as `media:` references, as the shared requirement **ADF media nodes in markdown** specifies. Jira media nodes without `alt` SHALL render with an empty name. `--json` output SHALL be unchanged.

#### Scenario: An embedded screenshot appears in the issue view

- **GIVEN** issue MR-4's description ends with the bold paragraph `Screenshot:` and an embedded image with `alt: "image-20251217-080021.png"` and UUID `0ab844aa-b95b-46bd-9d6c-a7d69ac7b901`
- **WHEN** the user runs `af jira get MR-4`
- **THEN** the Description section ends with `**Screenshot:**`, a blank line, and `![image-20251217-080021.png](media:0ab844aa-b95b-46bd-9d6c-a7d69ac7b901)`

#### Scenario: Media in a comment appears in the comment listing

- **GIVEN** a comment on PROJ-1 holds an embedded image with `alt: "trace.png"`
- **WHEN** the user runs `af jira comment PROJ-1`
- **THEN** the comment's text contains `![trace.png](media:<id>)`

### Requirement: Embedded media kept on Jira updates

When `af jira update <issue-key>` is given `--description` or `--description-file`, the CLI SHALL fetch the current description with `GET /rest/api/3/issue/{key}?fields=description`. The fetch SHALL come after the argument checks and after the input is read, and before the update is sent. The CLI SHALL send the document that `textToAdfKeepingMedia(markdown, currentDescription)` returns. `af jira comment edit <issue-key> <id>` SHALL do the same with `GET /rest/api/3/issue/{key}/comment/{id}`.

When the result lists removed media, the CLI SHALL print a warning on standard error after the update succeeds. The warning SHALL name each removed image or file (or `media <uuid>` when its name is unknown) and say that the attachments are still on the issue. The exit code SHALL stay 0.

A failed fetch SHALL be reported as a request error, and nothing SHALL be written. Commands that create content (`create`, adding a comment, transition and worklog comments) SHALL send media nodes with default attributes and SHALL make no extra request. Comments sent with `--internal` or `--public` are text, not ADF, and SHALL be unaffected. An `update` that does not change the description SHALL NOT fetch it. With `--json`, the output SHALL be unchanged, and the warning SHALL still go to standard error.

#### Scenario: Editing the text keeps an embedded image exactly

- **GIVEN** MR-4's description holds `mediaSingle { layout: "align-start", width: 694, widthType: "pixel" }` with `media { type: "file", id: "0ab844aa-b95b-46bd-9d6c-a7d69ac7b901", collection: "", alt: "image-20251217-080021.png", width: 1916, height: 155 }`
- **AND** `edited.md` is the output of `af jira get MR-4`'s description with one sentence reworded and the `media:` line kept
- **WHEN** the user runs `af jira update MR-4 --description-file edited.md`
- **THEN** a GET of MR-4's description is sent before the PUT
- **AND** the PUT's description holds the same `mediaSingle` and `media` attributes as before
- **AND** no warning is printed

#### Scenario: Removing a media line warns

- **GIVEN** MR-4's description holds the embedded image `image-20251217-080021.png`
- **WHEN** the user runs `af jira update MR-4 --description "Fixed; screenshot no longer relevant"`
- **THEN** the description is updated
- **AND** a warning naming `image-20251217-080021.png` and saying the attachment is still on the issue is printed on standard error
- **AND** the exit code is 0

#### Scenario: Clearing the description warns

- **GIVEN** MR-4's description holds one embedded image
- **WHEN** the user runs `af jira update MR-4 --description ""`
- **THEN** the description is cleared
- **AND** a warning naming the image is printed on standard error

#### Scenario: Editing a comment keeps its embedded image

- **GIVEN** comment 10042 on PROJ-1 holds an embedded image with `layout: "wide"`
- **WHEN** the user runs `af jira comment edit PROJ-1 10042 --body-file edited.md`, where `edited.md` keeps the comment's `media:` line
- **THEN** `GET /rest/api/3/issue/PROJ-1/comment/10042` is sent before the PUT
- **AND** the PUT's body holds the image with `layout: "wide"`

#### Scenario: Updates that do not touch the description make no extra request

- **WHEN** the user runs `af jira update MR-4 --summary "New title"`
- **THEN** no GET of the description is sent

#### Scenario: Adding a comment makes no extra request

- **WHEN** the user runs `af jira comment PROJ-1 --body "See ![shot.png](media:0ab844aa-b95b-46bd-9d6c-a7d69ac7b901)"`
- **THEN** only the comment POST is sent
- **AND** its body holds a `mediaInline` with that UUID and `collection: ""`

#### Scenario: The warning does not disturb JSON output

- **GIVEN** MR-4's description holds one embedded image
- **WHEN** the user runs `af jira update MR-4 --description "Text only" --json`
- **THEN** standard output holds only the JSON result
- **AND** the warning is printed on standard error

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

### Requirement: Jira HTTP errors and transient failures

Every error that `af jira` raises for a non-2xx Jira response SHALL start its message with `HTTP <status>`, followed by `: ` and Jira's message when there is one. When the response carries an `X-Seraph-LoginReason` header other than `OK`, the message SHALL add a line saying that Jira did not accept the credentials and the request ran anonymously, and the request SHALL NOT be retried. A response with status 429 SHALL be retried for any method, and a response with a 5xx status SHALL be retried for GET, HEAD and PUT only, at most 3 times. The wait SHALL be the `Retry-After` value, capped at 60 seconds, or else 1, 2 and 4 seconds. Each retry SHALL be announced on stderr. After the last retry the error for the last response SHALL be raised. When a command has finished, a request that is still waiting to be retried SHALL NOT be sent again, and the wait SHALL end at once.

#### Scenario: The status is part of the message

- **GIVEN** Jira answers 404 with the message "Issue does not exist or you do not have permission to see it."
- **WHEN** the user runs `af jira get PROJ-1`
- **THEN** the error reads `HTTP 404: Issue does not exist or you do not have permission to see it.`
- **AND** the request is sent once

#### Scenario: Rejected credentials are named

- **GIVEN** Jira answers 404 with the header `X-Seraph-LoginReason: AUTHENTICATED_FAILED`
- **WHEN** the user runs `af jira get PROJ-1`
- **THEN** the error has a line `Jira did not accept the credentials (X-Seraph-LoginReason: AUTHENTICATED_FAILED), so the request ran anonymously.`
- **AND** the request is sent once

#### Scenario: Rejected credentials are not retried

- **GIVEN** Jira answers a GET with 503 and the header `X-Seraph-LoginReason: AUTHENTICATED_FAILED`
- **WHEN** the user runs `af jira get PROJ-1`
- **THEN** the request is sent once
- **AND** the error has the line saying that Jira did not accept the credentials

#### Scenario: A failed command does not wait for another request's retry

- **GIVEN** Jira answers 404 for the issue and 429 with `Retry-After: 60` for its remote links
- **WHEN** the user runs `af jira get PROJ-1`
- **THEN** the error for the 404 is printed and af exits with code 1 without waiting
- **AND** the remote links request is not sent again

#### Scenario: A rate-limited request is retried

- **GIVEN** Jira answers 429 with `Retry-After: 5`, then 200
- **WHEN** the user runs `af jira comment PROJ-1 --body "Hi"`
- **THEN** af waits 5 seconds and sends the request again
- **AND** a line on stderr says that it is retrying
- **AND** the exit code is 0

#### Scenario: A 5xx on GET or PUT is retried

- **GIVEN** Jira answers 503, then success
- **WHEN** the user runs `af jira update PROJ-1 --description "Text"`
- **THEN** af waits 1 second and sends the same request again
- **AND** the exit code is 0

#### Scenario: A 5xx on POST is not retried

- **GIVEN** Jira answers 503 to a POST
- **WHEN** the user runs `af jira comment PROJ-1 --body "Hi"`
- **THEN** the error reads `HTTP 503: Service Unavailable`
- **AND** the request is sent once, so the comment is not added twice

#### Scenario: Retries run out

- **GIVEN** Jira answers 503 to every GET
- **WHEN** the user runs `af jira get PROJ-1`
- **THEN** the request is sent 4 times, waiting 1, 2 and 4 seconds in between
- **AND** the error for the last response is printed
- **AND** the exit code is 1
