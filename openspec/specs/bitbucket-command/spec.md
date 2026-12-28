# bitbucket-command Specification

## Purpose
TBD - created by archiving change add-bitbucket-support. Update Purpose after archive.

## Requirements

### Requirement: Bitbucket-specific credentials

The Bitbucket command SHALL authenticate using Bitbucket-specific environment variables, separate from the Jira/Confluence credentials, because Atlassian API tokens scoped for Jira/Confluence are not accepted by Bitbucket Cloud.

#### Scenario: Configuration with BITBUCKET variables

- **GIVEN** environment has `BITBUCKET_USERNAME` and `BITBUCKET_API_TOKEN`
- **WHEN** any bitbucket subcommand makes an API call
- **THEN** the request uses Basic auth with `BITBUCKET_USERNAME:BITBUCKET_API_TOKEN`

#### Scenario: Username falls back to email

- **GIVEN** `BITBUCKET_USERNAME` is unset
- **AND** `ATLASSIAN_EMAIL` (or `JIRA_EMAIL` as legacy fallback) is set
- **AND** `BITBUCKET_API_TOKEN` is set
- **WHEN** any bitbucket subcommand makes an API call
- **THEN** the request uses Basic auth with the email as the username

#### Scenario: Legacy BITBUCKET_APP_PASSWORD alias

- **GIVEN** `BITBUCKET_API_TOKEN` is unset
- **AND** `BITBUCKET_APP_PASSWORD` is set
- **WHEN** any bitbucket subcommand makes an API call
- **THEN** the request uses `BITBUCKET_APP_PASSWORD` as the token

#### Scenario: Missing credentials error

- **GIVEN** neither `BITBUCKET_API_TOKEN` nor `BITBUCKET_APP_PASSWORD` are set
- **WHEN** a bitbucket subcommand attempts an API call
- **THEN** an error names both env vars
- **AND** the error explains that Bitbucket Cloud requires a credential separate from Jira/Confluence
- **AND** the error references the workspace API token / app password generation pages

### Requirement: Bitbucket command with alias

The CLI SHALL provide an `af bitbucket` command for interacting with Bitbucket Cloud, with `af bb` accepted as an alias.

#### Scenario: Full command name routes to handler

- **WHEN** the user runs `af bitbucket pr list`
- **THEN** the bitbucket handler is invoked with subcommand `pr` and `list`

#### Scenario: Short alias routes to handler

- **WHEN** the user runs `af bb pr list`
- **THEN** the bitbucket handler is invoked with the same arguments as `af bitbucket pr list`

#### Scenario: No subcommand prints help

- **WHEN** the user runs `af bitbucket` with no further arguments
- **THEN** the bitbucket subcommand help is printed
- **AND** the exit code is 0

### Requirement: Workspace and repository resolution

The CLI SHALL resolve the target workspace and repository from explicit flags, configuration, or the local git remote, in that order.

#### Scenario: Explicit flags take precedence

- **GIVEN** the user runs a bitbucket subcommand with `--workspace W --repo R`
- **WHEN** any other source would resolve to different values
- **THEN** the values from `--workspace` and `--repo` are used

#### Scenario: Configuration provides defaults

- **GIVEN** `af.json` contains `bitbucket.workspace = "W"` and `bitbucket.repo = "R"`
- **AND** no `--workspace` or `--repo` flag is supplied
- **WHEN** a bitbucket subcommand runs
- **THEN** workspace `W` and repo `R` are used

#### Scenario: Git remote inference

- **GIVEN** no flags or configuration are present
- **AND** `git remote get-url origin` returns a URL whose hostname is `bitbucket.org`, `ssh.bitbucket.org`, or `altssh.bitbucket.org` and path is `W/R` (or `W/R.git`)
- **WHEN** a bitbucket subcommand runs
- **THEN** workspace `W` and repo `R` are used

#### Scenario: Resolution failure

- **GIVEN** no flags, no configuration, and the git remote does not point at `bitbucket.org`, `ssh.bitbucket.org`, or `altssh.bitbucket.org`
- **WHEN** a bitbucket subcommand that requires a workspace/repo runs
- **THEN** an error is printed naming all three resolution sources
- **AND** the exit code is 1

### Requirement: Pull request listing

The CLI SHALL list pull requests for the resolved repository, with optional state and author filters. Because Bitbucket returns only open pull requests when no `state` parameter is sent, every state filter SHALL be sent explicitly as one or more `state` query parameters.

#### Scenario: Default lists open pull requests

- **WHEN** the user runs `af bitbucket pr list`
- **THEN** only pull requests with state `OPEN` are returned

#### Scenario: State filter

- **WHEN** the user runs `af bitbucket pr list --state MERGED`
- **THEN** only pull requests with state `MERGED` are returned

#### Scenario: All states

- **WHEN** the user runs `af bitbucket pr list --state ALL`
- **THEN** pull requests in any state are returned
- **AND** the request carries a `state` parameter for each of `OPEN`, `MERGED`, `DECLINED`, and `SUPERSEDED`

#### Scenario: Mine filter

- **WHEN** the user runs `af bitbucket pr list --mine`
- **THEN** only pull requests authored by the authenticated user are returned

#### Scenario: Pagination is automatic

- **GIVEN** the result set spans multiple API pages
- **WHEN** the user runs `af bitbucket pr list`
- **THEN** all pages are fetched and combined before output

### Requirement: Authored pull requests across workspaces

The CLI SHALL list the pull requests authored by the authenticated account across every workspace the account belongs to, without requiring a resolved repository. The command SHALL issue only HTTP GET requests, SHALL support `--json`, and SHALL NOT use the removed `GET /2.0/pullrequests/{selected_user}` endpoint.

#### Scenario: Default lists my open pull requests in every workspace

- **GIVEN** the authenticated account belongs to workspaces `W1` and `W2`
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** the authenticated account is resolved via `GET /user`
- **AND** the workspaces are discovered via `GET /user/workspaces`
- **AND** `GET /workspaces/{ws}/pullrequests/{account}` is requested for both `W1` and `W2` with `state=OPEN`
- **AND** only pull requests authored by the authenticated account are listed

#### Scenario: Works outside a Bitbucket checkout

- **GIVEN** the current directory has no `af.json` Bitbucket configuration and no bitbucket.org origin remote
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** no workspace/repository resolution error is printed
- **AND** the pull requests are listed

#### Scenario: Configuration and git remote do not narrow the search

- **GIVEN** `af.json` contains `bitbucket.workspace = "W1"` and the account also belongs to `W2`
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** pull requests from both `W1` and `W2` are listed

#### Scenario: Explicit workspace narrows the search

- **WHEN** the user runs `af bitbucket pr mine --workspace W1`
- **THEN** `GET /user/workspaces` is not requested
- **AND** only pull requests from workspace `W1` are listed

#### Scenario: State filter

- **WHEN** the user runs `af bitbucket pr mine --state MERGED`
- **THEN** each workspace request carries `state=MERGED`
- **AND** only merged pull requests are listed

#### Scenario: All states

- **WHEN** the user runs `af bitbucket pr mine --state ALL`
- **THEN** each workspace request carries a `state` parameter for each of `OPEN`, `MERGED`, `DECLINED`, and `SUPERSEDED`

#### Scenario: Invalid state

- **WHEN** the user runs `af bitbucket pr mine --state BOGUS`
- **THEN** an error naming the invalid state is printed
- **AND** no API request is made
- **AND** the exit code is 1

#### Scenario: Results are merged newest first

- **GIVEN** pull requests are returned from more than one workspace
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** the combined list is ordered by `updated_on`, most recent first

#### Scenario: Output identifies the repository

- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** each row shows the destination repository's full name (`workspace/repo`) alongside the pull request id, state, title, branches, and updated time

#### Scenario: Limit bounds the results fetched

- **WHEN** the user runs `af bitbucket pr mine --limit 10`
- **THEN** at most 10 pull requests are listed
- **AND** they are the 10 most recently updated across all searched workspaces
- **AND** pagination in each workspace stops once that workspace has yielded 10 pull requests

#### Scenario: Invalid limit

- **WHEN** the user runs `af bitbucket pr mine --limit 0`
- **THEN** an error stating that `--limit` must be a positive integer is printed
- **AND** the exit code is 1

#### Scenario: Pagination is automatic without a limit

- **GIVEN** a workspace's result set spans multiple API pages
- **WHEN** the user runs `af bitbucket pr mine` without `--limit`
- **THEN** all pages are fetched and combined before output

#### Scenario: Inaccessible workspace is skipped with a warning

- **GIVEN** the account belongs to workspaces `W1` and `W2`
- **AND** the request for `W2` fails with HTTP 403 or 404
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** a warning naming `W2` is printed to stderr
- **AND** the pull requests from `W1` are still listed
- **AND** the exit code is 0

#### Scenario: Other errors fail the command

- **GIVEN** a workspace request fails with an error other than HTTP 403 or 404
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** the error is printed to stderr
- **AND** the exit code is 1

#### Scenario: Insufficient token scope

- **GIVEN** the token lacks the Account read scope
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** an error explaining the required token scope is printed
- **AND** the exit code is 1

#### Scenario: No pull requests

- **GIVEN** the authenticated account has no pull requests in the requested state
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** a "no pull requests" message is rendered
- **AND** the exit code is 0

#### Scenario: JSON output

- **WHEN** the user runs `af bitbucket pr mine --json`
- **THEN** the output is a single JSON array of the raw pull request objects from every searched workspace, merged newest first
- **AND** workspace warnings, if any, go to stderr only
- **AND** no human-formatted text is mixed into stdout

### Requirement: Pull request retrieval

The CLI SHALL fetch a single pull request by id.

#### Scenario: Get by id

- **WHEN** the user runs `af bitbucket pr get 42`
- **THEN** the pull request with id `42` is fetched and rendered

#### Scenario: Not found

- **WHEN** the user runs `af bitbucket pr get` with a non-existent id
- **THEN** an error is printed
- **AND** the exit code is 1

### Requirement: Pull request creation

The CLI SHALL create a pull request, with sensible defaults for source and target branches. The source branch MAY be supplied via `--from`, `--source`, or `--src` (all equivalent). The target branch MAY be supplied via `--to`, `--destination`, or `--dest` (all equivalent). When multiple equivalent flags are supplied in the same invocation, the value occurring later on the command line SHALL be used.

#### Scenario: Default source branch is current branch

- **GIVEN** the working directory is on branch `feature/x`
- **AND** no `--from` flag is supplied
- **WHEN** the user runs `af bitbucket pr create --title T`
- **THEN** the source branch in the request body is `feature/x`

#### Scenario: Default target is repository main branch

- **GIVEN** no `--to` flag is supplied
- **AND** the repository's main branch is `main`
- **WHEN** the user runs `af bitbucket pr create --title T`
- **THEN** the destination branch in the request body is `main`

#### Scenario: Description from inline flag

- **WHEN** the user runs `af bitbucket pr create --title T --description "Body"`
- **THEN** the request body's description field is `Body`

#### Scenario: Description from file

- **WHEN** the user runs `af bitbucket pr create --title T --description-file ./body.md`
- **THEN** the request body's description field is the contents of `body.md`

#### Scenario: Reviewers by account id

- **WHEN** the user runs `af bitbucket pr create --title T --reviewers a1,a2`
- **THEN** the request body's `reviewers` field is `[{account_id: "a1"}, {account_id: "a2"}]`

#### Scenario: Draft pull request

- **WHEN** the user runs `af bitbucket pr create --title T --draft`
- **THEN** the request body's `draft` field is `true`

#### Scenario: Source branch via `--source` alias

- **WHEN** the user runs `af bitbucket pr create --title T --source feature/x`
- **THEN** the source branch in the request body is `feature/x`

#### Scenario: Source branch via `--src` alias

- **WHEN** the user runs `af bitbucket pr create --title T --src feature/x`
- **THEN** the source branch in the request body is `feature/x`

#### Scenario: Destination branch via `--destination` alias

- **WHEN** the user runs `af bitbucket pr create --title T --destination develop`
- **THEN** the destination branch in the request body is `develop`

#### Scenario: Destination branch via `--dest` alias

- **WHEN** the user runs `af bitbucket pr create --title T --dest develop`
- **THEN** the destination branch in the request body is `develop`

#### Scenario: Later flag wins when canonical and alias conflict

- **WHEN** the user runs `af bitbucket pr create --title T --to main --dest develop`
- **THEN** the destination branch in the request body is `develop`

#### Scenario: Earlier flag is overridden by later canonical flag

- **WHEN** the user runs `af bitbucket pr create --title T --src feature/a --from feature/b`
- **THEN** the source branch in the request body is `feature/b`

### Requirement: Pull request update

The CLI SHALL update the title, description, reviewers and draft state of an existing open pull request. `pr update` SHALL accept `--ready`, which marks a draft ready for review, and `--draft`, which moves an open pull request back to draft. The two flags SHALL be mutually exclusive. Either MAY be combined with `--title`, `--description` / `--description-file` and `--reviewers`, and the combination SHALL be sent as one PUT. At least one of these change flags SHALL be given. Without one, the CLI SHALL print an error listing the change flags and send no request.

Before it sends the PUT, the CLI SHALL fetch the pull request with `GET …/pullrequests/{id}`, and then SHALL:

- print an error and send no PUT when the pull request's state is not `OPEN`;
- preserve every field the user did not change (title, description and reviewers) by resending its current value from the fetched pull request, so that every PUT carries the title, the description and the reviewers;
- send `draft` only when `--ready` or `--draft` changes the pull request's draft state;
- when `--ready` or `--draft` is the only change flag and the pull request is already in the requested state, print a notice saying so, send no PUT, and exit with code 0.

`--reviewers` SHALL replace the whole reviewer list, and an empty `--reviewers ""` SHALL clear it. An inline `--description ""` SHALL clear the description. Mutually exclusive flags and a missing change flag SHALL be reported before any file or standard input is read and before any request is sent. A description file or standard input SHALL be read before the pull request is fetched. On success, the CLI SHALL print the updated pull request, or with `--json` the raw pull request that the PUT returned. When Bitbucket rejects the PUT with HTTP 400 and an error message that mentions reviewers, the CLI SHALL print Bitbucket's error, then a hint to pass `--reviewers` explicitly or to remove the inactive reviewer in Bitbucket, and SHALL exit with code 1.

#### Scenario: Update title

- **GIVEN** pull request 42 is open, with a description and reviewers `a1` and `a2`
- **AND** every PUT resends the current value of each field the user does not change
- **WHEN** the user runs `af bitbucket pr update 42 --title "New title"`
- **THEN** a GET of pull request 42 is made before the PUT
- **AND** the PUT sets the title to `New title`
- **AND** the PUT preserves the existing description and reviewers `a1` and `a2` by resending their current values

#### Scenario: Update description from file

- **GIVEN** every PUT resends the current value of each field the user does not change
- **WHEN** the user runs `af bitbucket pr update 42 --description-file ./body.md`
- **THEN** a PUT is made with the new description from the file
- **AND** the PUT preserves the existing title and reviewers by resending their current values

#### Scenario: Reviewers replace the list

- **GIVEN** pull request 42 is open with reviewers `a1` and `a2`
- **WHEN** the user runs `af bitbucket pr update 42 --reviewers a3`
- **THEN** the PUT body's `reviewers` field is `[{account_id: "a3"}]`

#### Scenario: Clear the description

- **WHEN** the user runs `af bitbucket pr update 42 --description ""`
- **THEN** the PUT body's `description` field is the empty string

#### Scenario: Clear the reviewers

- **GIVEN** pull request 42 is open with reviewers `a1` and `a2`
- **WHEN** the user runs `af bitbucket pr update 42 --reviewers ""`
- **THEN** the PUT body's `reviewers` field is an empty list

#### Scenario: Mark a draft ready for review

- **GIVEN** pull request 42 is an open draft
- **WHEN** the user runs `af bitbucket pr update 42 --ready`
- **THEN** the PUT body's `draft` field is `false`

#### Scenario: Move an open pull request back to draft

- **GIVEN** pull request 42 is open and is not a draft
- **WHEN** the user runs `af bitbucket pr update 42 --draft`
- **THEN** the PUT body's `draft` field is `true`

#### Scenario: Finish a draft in one request

- **GIVEN** pull request 42 is an open draft
- **WHEN** the user runs `af bitbucket pr update 42 --description-file ./final.md --ready`
- **THEN** exactly one PUT is made
- **AND** its body carries the description from `final.md` and `draft: false`

#### Scenario: Draft state already as requested

- **GIVEN** pull request 42 is open and is not a draft
- **WHEN** the user runs `af bitbucket pr update 42 --ready`
- **THEN** a notice that pull request 42 is already ready for review is printed
- **AND** no PUT is made
- **AND** the exit code is 0

#### Scenario: Already-ready notice with JSON output

- **GIVEN** pull request 42 is open and is not a draft
- **WHEN** the user runs `af bitbucket pr update 42 --ready --json`
- **THEN** the fetched pull request is printed as JSON on standard output
- **AND** the notice is printed on standard error
- **AND** no PUT is made

#### Scenario: Unchanged draft state is not sent

- **GIVEN** pull request 42 is open and is not a draft
- **WHEN** the user runs `af bitbucket pr update 42 --title "T2" --ready`
- **THEN** the PUT sets the title to `T2`
- **AND** the PUT body has no `draft` field

#### Scenario: Ready and draft are mutually exclusive

- **WHEN** the user runs `af bitbucket pr update 42 --ready --draft`
- **THEN** an error naming the conflict is printed
- **AND** no request is sent
- **AND** the exit code is 1

#### Scenario: Pull request that is not open

- **GIVEN** pull request 42 has state `MERGED`
- **WHEN** the user runs `af bitbucket pr update 42 --title T`
- **THEN** an error saying that pull request 42 is `MERGED` and only open pull requests can be updated is printed
- **AND** no PUT is made
- **AND** the exit code is 1

#### Scenario: No change flag

- **WHEN** the user runs `af bitbucket pr update 42`
- **THEN** an error listing `--title`, `--description`, `--description-file`, `--reviewers`, `--ready` and `--draft` is printed
- **AND** no request is sent
- **AND** the exit code is 1

#### Scenario: Resent reviewer list is rejected

- **GIVEN** pull request 42 is open, and one of its reviewers is no longer an active user
- **AND** Bitbucket rejects the PUT with HTTP 400 and an error message that mentions reviewers
- **WHEN** the user runs `af bitbucket pr update 42 --title "New title"`
- **THEN** Bitbucket's error message is printed
- **AND** a hint to pass `--reviewers` explicitly, or to remove the inactive reviewer in Bitbucket, is printed
- **AND** the exit code is 1

### Requirement: Pull request lifecycle actions

The CLI SHALL provide approve, unapprove, request-changes, merge, and decline operations on a pull request.

#### Scenario: Approve

- **WHEN** the user runs `af bitbucket pr approve 42`
- **THEN** a POST request is made to the approve endpoint of pull request 42

#### Scenario: Unapprove

- **WHEN** the user runs `af bitbucket pr unapprove 42`
- **THEN** a DELETE request is made to the approve endpoint of pull request 42

#### Scenario: Request changes

- **WHEN** the user runs `af bitbucket pr request-changes 42`
- **THEN** a POST request is made to the request-changes endpoint of pull request 42

#### Scenario: Merge with strategy

- **WHEN** the user runs `af bitbucket pr merge 42 --strategy squash`
- **THEN** a POST request is made to the merge endpoint with `merge_strategy = "squash"`

#### Scenario: Merge closes source branch

- **WHEN** the user runs `af bitbucket pr merge 42 --close-source`
- **THEN** the merge body includes `close_source_branch = true`

#### Scenario: Decline

- **WHEN** the user runs `af bitbucket pr decline 42`
- **THEN** a POST request is made to the decline endpoint of pull request 42

### Requirement: Pull request diff

The CLI SHALL fetch and print the unified diff of a pull request.

#### Scenario: Diff to stdout

- **WHEN** the user runs `af bitbucket pr diff 42`
- **THEN** the unified diff is printed to stdout as plain text

### Requirement: Pull request comment listing and retrieval

The CLI SHALL list and fetch pull request comments, including general, inline, and reply comments. When a comment carries resolution information, the CLI SHALL render its resolution state (resolved or open) alongside the comment. The `comment list` subcommand SHALL accept optional `--resolved` and `--unresolved` flags that filter the listing by thread resolution state. Because resolution is a property of a comment thread (carried on the thread's top-level comment), filtering SHALL operate on whole threads by their root: a thread is included only when its root comment's resolution state matches the requested filter, and when included the thread's replies SHALL be retained. The filter SHALL be applied before rendering so that `--json` emits the filtered set. The `--resolved` and `--unresolved` flags SHALL be mutually exclusive.

#### Scenario: List all comments

- **WHEN** the user runs `af bitbucket pr comment list 42`
- **THEN** all comments on pull request 42 are fetched across all pages and rendered

#### Scenario: Get single comment

- **WHEN** the user runs `af bitbucket pr comment get 42 100`
- **THEN** comment 100 on pull request 42 is fetched and rendered

#### Scenario: Resolution state is shown for resolved threads

- **GIVEN** the comment resolution response shape has been verified during implementation
- **WHEN** the user lists or gets a comment whose thread has been resolved
- **THEN** the rendered output marks the comment as resolved, including who resolved it and when when that information is present

#### Scenario: Open threads are distinguishable from resolved threads

- **WHEN** the user lists comments containing both resolved and unresolved threads
- **THEN** the rendered output visually distinguishes resolved comments from open ones

#### Scenario: Filter to resolved threads

- **GIVEN** pull request 42 has both resolved and unresolved comment threads, each with replies
- **WHEN** the user runs `af bitbucket pr comment list 42 --resolved`
- **THEN** only threads whose root comment is resolved are rendered
- **AND** the replies belonging to each retained resolved thread are also rendered

#### Scenario: Filter to unresolved threads

- **GIVEN** pull request 42 has both resolved and unresolved comment threads, each with replies
- **WHEN** the user runs `af bitbucket pr comment list 42 --unresolved`
- **THEN** only threads whose root comment is open (no resolution) are rendered
- **AND** the replies belonging to each retained open thread are also rendered

#### Scenario: Filter applies to JSON output

- **WHEN** the user runs `af bitbucket pr comment list 42 --unresolved --json`
- **THEN** the emitted JSON array contains only the comments belonging to unresolved threads

#### Scenario: Resolved and unresolved filters are mutually exclusive

- **WHEN** the user runs `af bitbucket pr comment list 42 --resolved --unresolved`
- **THEN** an error is printed naming the conflict
- **AND** the exit code is 1

### Requirement: Pull request comment creation

The CLI SHALL create general, inline, and reply comments on a pull request through one `add` subcommand whose body shape is determined by flags.

#### Scenario: General comment from inline body

- **WHEN** the user runs `af bitbucket pr comment add 42 --body "looks good"`
- **THEN** a POST is made with body `{content: {raw: "looks good"}}`

#### Scenario: General comment from file

- **WHEN** the user runs `af bitbucket pr comment add 42 --body-file ./note.md`
- **THEN** a POST is made with body `{content: {raw: <file contents>}}`

#### Scenario: Inline comment

- **WHEN** the user runs `af bitbucket pr comment add 42 --body "see here" --file src/foo.ts --line 10`
- **THEN** a POST is made with body `{content: {raw: "see here"}, inline: {path: "src/foo.ts", to: 10}}`

#### Scenario: Reply comment

- **WHEN** the user runs `af bitbucket pr comment add 42 --body "agreed" --reply-to 100`
- **THEN** a POST is made with body `{content: {raw: "agreed"}, parent: {id: 100}}`

#### Scenario: Inline reply comment

- **WHEN** the user runs `af bitbucket pr comment add 42 --body "+1" --reply-to 100 --file src/foo.ts --line 10`
- **THEN** a POST is made with body containing both `parent` and `inline` fields

#### Scenario: Body and body-file are mutually exclusive

- **WHEN** the user runs `af bitbucket pr comment add 42 --body "x" --body-file ./y.md`
- **THEN** an error is printed naming the conflict
- **AND** the exit code is 1

### Requirement: Pull request comment update and deletion

The CLI SHALL update and delete pull request comments by id.

#### Scenario: Update comment body

- **WHEN** the user runs `af bitbucket pr comment update 42 100 --body "revised"`
- **THEN** a PUT request is made to the comment 100 endpoint with `{content: {raw: "revised"}}`

#### Scenario: Delete comment

- **WHEN** the user runs `af bitbucket pr comment delete 42 100`
- **THEN** a DELETE request is made to the comment 100 endpoint

### Requirement: Pull request task listing

The CLI SHALL list pull request tasks across all pages. The `task list` subcommand SHALL accept optional `--resolved` and `--unresolved` flags that filter the listing by task state. The filter SHALL be applied before rendering so that `--json` emits the filtered set. The `--resolved` and `--unresolved` flags SHALL be mutually exclusive.

#### Scenario: List tasks

- **WHEN** the user runs `af bitbucket pr task list 42`
- **THEN** all tasks on pull request 42 are fetched across all pages and rendered with their resolved/unresolved state

#### Scenario: Filter to resolved tasks

- **GIVEN** pull request 42 has both resolved and unresolved tasks
- **WHEN** the user runs `af bitbucket pr task list 42 --resolved`
- **THEN** only tasks whose state is resolved are rendered

#### Scenario: Filter to unresolved tasks

- **GIVEN** pull request 42 has both resolved and unresolved tasks
- **WHEN** the user runs `af bitbucket pr task list 42 --unresolved`
- **THEN** only tasks whose state is unresolved are rendered

#### Scenario: Task list filter applies to JSON output

- **WHEN** the user runs `af bitbucket pr task list 42 --resolved --json`
- **THEN** the emitted JSON array contains only tasks whose state is resolved

#### Scenario: Resolved and unresolved task filters are mutually exclusive

- **WHEN** the user runs `af bitbucket pr task list 42 --resolved --unresolved`
- **THEN** an error is printed naming the conflict
- **AND** the exit code is 1

### Requirement: Pull request task creation

The CLI SHALL create pull request tasks, optionally linked to an existing comment.

#### Scenario: Standalone task

- **WHEN** the user runs `af bitbucket pr task add 42 --body "rename this"`
- **THEN** a POST is made to the tasks endpoint with `{content: {raw: "rename this"}}`

#### Scenario: Task linked to a comment

- **GIVEN** the body shape for linking a task to a comment has been verified during implementation
- **WHEN** the user runs `af bitbucket pr task add 42 --body "rename this" --on-comment 100`
- **THEN** a POST is made to the tasks endpoint with the verified body shape including a reference to comment 100

### Requirement: Pull request task update and resolution

The CLI SHALL update task content and toggle resolved/unresolved state.

#### Scenario: Update task body

- **WHEN** the user runs `af bitbucket pr task update 42 7 --body "actually rename to bar"`
- **THEN** a PUT is made to the task 7 endpoint with `{content: {raw: "actually rename to bar"}}`

#### Scenario: Resolve task

- **GIVEN** the resolve body shape has been verified during implementation
- **WHEN** the user runs `af bitbucket pr task update 42 7 --resolved`
- **THEN** a PUT is made to the task 7 endpoint with the verified state field set to the resolved value

#### Scenario: Unresolve task

- **GIVEN** the resolve body shape has been verified during implementation
- **WHEN** the user runs `af bitbucket pr task update 42 7 --unresolved`
- **THEN** a PUT is made to the task 7 endpoint with the verified state field set to the unresolved value

#### Scenario: Resolved and unresolved are mutually exclusive

- **WHEN** the user runs `af bitbucket pr task update 42 7 --resolved --unresolved`
- **THEN** an error is printed naming the conflict
- **AND** the exit code is 1

### Requirement: Pull request task deletion

The CLI SHALL delete pull request tasks by id.

#### Scenario: Delete task

- **WHEN** the user runs `af bitbucket pr task delete 42 7`
- **THEN** a DELETE request is made to the task 7 endpoint

### Requirement: Pipeline listing

The CLI SHALL list pipelines for the resolved repository, with optional branch and status filters.

#### Scenario: List most recent pipelines

- **WHEN** the user runs `af bitbucket pipeline list`
- **THEN** pipelines are returned sorted by `created_on` descending

#### Scenario: Branch filter

- **WHEN** the user runs `af bitbucket pipeline list --branch main`
- **THEN** only pipelines triggered on branch `main` are returned

#### Scenario: Status filter

- **WHEN** the user runs `af bitbucket pipeline list --status FAILED`
- **THEN** only failed pipelines are returned

### Requirement: Pipeline retrieval

The CLI SHALL fetch a single pipeline by uuid or build number.

#### Scenario: Get by uuid

- **WHEN** the user runs `af bitbucket pipeline get {uuid}`
- **THEN** the pipeline with that uuid is fetched and rendered

#### Scenario: Get by build number

- **WHEN** the user runs `af bitbucket pipeline get 1234`
- **THEN** the pipeline with build number `1234` is fetched and rendered

### Requirement: Pipeline triggering

The CLI SHALL trigger a new pipeline run targeting a branch, commit, or custom pipeline definition, with optional variables.

#### Scenario: Trigger on branch

- **WHEN** the user runs `af bitbucket pipeline trigger --branch main`
- **THEN** a POST is made with `target.ref_type = "branch"` and `target.ref_name = "main"`

#### Scenario: Trigger on commit

- **WHEN** the user runs `af bitbucket pipeline trigger --commit abcd1234`
- **THEN** a POST is made with `target.commit.hash = "abcd1234"`

#### Scenario: Trigger custom pipeline

- **WHEN** the user runs `af bitbucket pipeline trigger --branch main --custom nightly`
- **THEN** a POST is made with `target.selector.type = "custom"` and `target.selector.pattern = "nightly"`

#### Scenario: Trigger with variables

- **WHEN** the user runs `af bitbucket pipeline trigger --branch main --var FOO=bar --var BAZ=qux`
- **THEN** the request body includes a `variables` array with both `FOO=bar` and `BAZ=qux`

### Requirement: Pipeline stop

The CLI SHALL stop a running pipeline.

#### Scenario: Stop pipeline

- **WHEN** the user runs `af bitbucket pipeline stop {uuid}`
- **THEN** a POST is made to the `/pipelines/{uuid}/stopPipeline` endpoint

### Requirement: Pipeline step listing

The CLI SHALL list the steps of a pipeline.

#### Scenario: List steps

- **WHEN** the user runs `af bitbucket pipeline steps {uuid}`
- **THEN** all steps of the pipeline are fetched and rendered with their state and durations

### Requirement: Pipeline step logs

The CLI SHALL fetch step logs as plain text in one-shot mode and stream them via polling in follow mode.

#### Scenario: One-shot log

- **WHEN** the user runs `af bitbucket pipeline logs {uuid} {step-uuid}`
- **THEN** the full step log is fetched once and printed to stdout as plain text

#### Scenario: Follow mode polls until terminal

- **WHEN** the user runs `af bitbucket pipeline logs {uuid} {step-uuid} --follow`
- **THEN** the step log is fetched repeatedly, with each fetch emitting only the bytes that are new since the previous fetch
- **AND** polling stops once the step's status is one of `SUCCESSFUL`, `FAILED`, `STOPPED`, or `ERROR`

### Requirement: Member account-id lookup

The CLI SHALL provide a `members` subcommand that returns workspace members and their account ids, with optional query filtering.

#### Scenario: List all workspace members

- **WHEN** the user runs `af bitbucket members`
- **THEN** workspace members are listed with their display name and account id

#### Scenario: Query by name

- **WHEN** the user runs `af bitbucket members --query alice`
- **THEN** only workspace members whose display name or username matches the query are listed

### Requirement: JSON output mode

Every bitbucket subcommand that produces structured output SHALL support a `--json` flag that emits the raw API response.

#### Scenario: List in JSON mode

- **WHEN** the user runs `af bitbucket pr list --json`
- **THEN** the output is a JSON array containing every pull request from every page
- **AND** no human-formatted text is mixed into stdout

#### Scenario: Get in JSON mode

- **WHEN** the user runs `af bitbucket pr get 42 --json`
- **THEN** the output is the single JSON object returned by the API

#### Scenario: Errors still go to stderr in JSON mode

- **WHEN** a bitbucket subcommand with `--json` fails
- **THEN** the error message is printed to stderr
- **AND** stdout contains no partial or invalid JSON
- **AND** the exit code is 1

### Requirement: Pull request comment resolution

The CLI SHALL resolve and reopen pull request comment threads by id through dedicated `comment resolve` and `comment reopen` subcommands. Both subcommands SHALL support `--json` to emit the raw API response.

#### Scenario: Resolve a comment thread

- **GIVEN** the comment resolution endpoint and request shape have been verified during implementation
- **WHEN** the user runs `af bitbucket pr comment resolve 42 100`
- **THEN** a request is made to the verified resolve endpoint for comment 100 on pull request 42
- **AND** the comment is reported as resolved

#### Scenario: Reopen a resolved comment thread

- **GIVEN** the comment resolution endpoint and request shape have been verified during implementation
- **WHEN** the user runs `af bitbucket pr comment reopen 42 100`
- **THEN** a request is made to the verified reopen endpoint for comment 100 on pull request 42
- **AND** the comment is reported as open/unresolved

#### Scenario: Raw JSON output for resolution

- **WHEN** the user runs `af bitbucket pr comment resolve 42 100 --json`
- **THEN** the raw API response is emitted as JSON

#### Scenario: Resolution requires a comment id

- **WHEN** the user runs `af bitbucket pr comment resolve 42` without a comment id
- **THEN** an error is printed naming the missing argument
- **AND** the exit code is 1

### Requirement: Read-only inspection surface

The CLI SHALL provide a read-only inspection surface for the resolved repository and the authenticated account. Every command in this surface SHALL be a read (HTTP GET) with no side effects, SHALL support `--json` to emit the raw API response, and SHALL exit `0` on success and `1` on error. These commands SHALL use the same workspace/repository resolution as the rest of `af bitbucket`.

#### Scenario: Commands are read-only

- **WHEN** the user runs any inspection command (`whoami`, `repo`, `branch`, `tag`, `commit`, `src`, `diff`, `pr activity`, `pr status`, `pr reviewers`)
- **THEN** only HTTP GET requests are issued
- **AND** no repository, pull request, or account state is modified

#### Scenario: JSON output is available

- **WHEN** the user adds `--json` to any inspection command
- **THEN** the raw Bitbucket API response is emitted instead of the rendered view

### Requirement: Authenticated identity

The CLI SHALL report the account the configured token authenticates as.

#### Scenario: Show current account

- **WHEN** the user runs `af bitbucket whoami`
- **THEN** the authenticated account's username, display name, and account id are rendered

#### Scenario: Insufficient token scope

- **GIVEN** the token lacks the Account read scope
- **WHEN** the user runs `af bitbucket whoami`
- **THEN** an error explaining the required token scope is printed
- **AND** the exit code is 1

### Requirement: Repository listing

The CLI SHALL list the repositories in the resolved workspace, with optional query, role, and sort controls.

#### Scenario: List workspace repositories

- **WHEN** the user runs `af bitbucket repo list`
- **THEN** the workspace's repositories are listed
- **AND** all pages are fetched and combined before output

#### Scenario: Query, role, and sort filters

- **WHEN** the user runs `af bitbucket repo list --query 'name~"api"' --role contributor --sort -updated_on`
- **THEN** the `q`, `role`, and `sort` query parameters are forwarded to the API

### Requirement: Repository retrieval

The CLI SHALL fetch and render a single repository's metadata for the resolved target.

#### Scenario: Get the resolved repository

- **WHEN** the user runs `af bitbucket repo get`
- **THEN** the repository's name, main branch, privacy, size, and project are rendered

### Requirement: Branch listing and retrieval

The CLI SHALL list branches and fetch a single branch for the resolved repository.

#### Scenario: List branches

- **WHEN** the user runs `af bitbucket branch list`
- **THEN** the repository's branches and their target commits are listed

#### Scenario: Filter and sort branches

- **WHEN** the user runs `af bitbucket branch list --query 'name~"feature"' --sort -target.date`
- **THEN** the `q` and `sort` query parameters are forwarded to the API

#### Scenario: Get a single branch

- **WHEN** the user runs `af bitbucket branch get main`
- **THEN** the `main` branch and its head commit are rendered

### Requirement: Tag listing and retrieval

The CLI SHALL list tags and fetch a single tag for the resolved repository.

#### Scenario: List tags

- **WHEN** the user runs `af bitbucket tag list`
- **THEN** the repository's tags and their target commits are listed

#### Scenario: Get a single tag

- **WHEN** the user runs `af bitbucket tag get v1.2.0`
- **THEN** the `v1.2.0` tag and its target commit are rendered

### Requirement: Commit listing

The CLI SHALL list commits for the resolved repository, optionally scoped to a branch and to an include/exclude revision range, bounded by a limit.

#### Scenario: List recent commits

- **WHEN** the user runs `af bitbucket commit list`
- **THEN** commits reachable from the repository's main branch are listed, newest first

#### Scenario: List commits on a branch

- **WHEN** the user runs `af bitbucket commit list --branch feature/x`
- **THEN** commits reachable from `feature/x` are listed

#### Scenario: Restrict to a revision range

- **WHEN** the user runs `af bitbucket commit list --include feature/x --exclude main`
- **THEN** the `include` and `exclude` parameters are forwarded so only commits on `feature/x` not yet on `main` are listed

#### Scenario: Limit bounds the history fetched

- **WHEN** the user runs `af bitbucket commit list --limit 10`
- **THEN** at most 10 commits are returned
- **AND** pagination stops once the limit is reached

### Requirement: Commit retrieval with diff formats

The CLI SHALL fetch a single commit and, on request, its diff, diffstat, or patch.

#### Scenario: Get a commit

- **WHEN** the user runs `af bitbucket commit get <sha>`
- **THEN** the commit's author, date, and message are rendered

#### Scenario: Commit diff

- **WHEN** the user runs `af bitbucket commit get <sha> --diff`
- **THEN** the commit's raw unified diff is written to stdout

#### Scenario: Commit diffstat

- **WHEN** the user runs `af bitbucket commit get <sha> --diffstat`
- **THEN** the per-file added/removed summary for the commit is rendered

#### Scenario: Commit patch

- **WHEN** the user runs `af bitbucket commit get <sha> --patch`
- **THEN** the commit's mbox-style patch is written to stdout

### Requirement: Source file read

The CLI SHALL read the raw content of a file at a given ref, defaulting to the repository's main branch.

#### Scenario: Read a file at the default ref

- **WHEN** the user runs `af bitbucket src read package.json`
- **THEN** the raw content of `package.json` at the repository's main branch is written to stdout

#### Scenario: Read a file at an explicit ref

- **WHEN** the user runs `af bitbucket src read src/index.ts --ref develop`
- **THEN** the raw content of `src/index.ts` at `develop` is written to stdout

### Requirement: Source directory browse

The CLI SHALL list the entries of a directory at a given ref, defaulting to the repository's main branch and the repository root.

#### Scenario: List the repository root

- **WHEN** the user runs `af bitbucket src ls`
- **THEN** the top-level files and directories at the main branch are listed

#### Scenario: List a subdirectory recursively at a ref

- **WHEN** the user runs `af bitbucket src ls src --ref main --recursive`
- **THEN** the entries under `src` at `main` are listed, descending into subdirectories

### Requirement: Arbitrary revision diff

The CLI SHALL produce a diff or diffstat between arbitrary revisions, expressed as a Bitbucket revspec.

#### Scenario: Diff between two refs

- **WHEN** the user runs `af bitbucket diff main..feature/x`
- **THEN** the raw diff for the `main..feature/x` revspec is written to stdout

#### Scenario: Diffstat between two refs

- **WHEN** the user runs `af bitbucket diff main..feature/x --stat`
- **THEN** the per-file changed summary for the revspec is rendered

### Requirement: Pull request activity feed

The CLI SHALL render the chronological activity feed of a pull request, bounded by a limit.

#### Scenario: Show activity

- **WHEN** the user runs `af bitbucket pr activity 42`
- **THEN** the pull request's approvals, change requests, updates, and comment events are rendered in order

#### Scenario: Limit the feed

- **WHEN** the user runs `af bitbucket pr activity 42 --limit 20`
- **THEN** at most 20 activity entries are returned

### Requirement: Pull request status aggregation

The CLI SHALL render the build/commit statuses attached to a pull request so the gate state is visible.

#### Scenario: Show statuses

- **WHEN** the user runs `af bitbucket pr status 42`
- **THEN** each status's key, state, name, and url are rendered, grouped by commit

#### Scenario: Read-only exit code

- **WHEN** the user runs `af bitbucket pr status 42` and a status is `FAILED`
- **THEN** the failed status is rendered
- **AND** the command still exits `0` (it is informational)

### Requirement: Pull request reviewers

The CLI SHALL render a pull request's reviewers and participants with their approval state, derived from the pull request's participants.

#### Scenario: Show reviewers

- **WHEN** the user runs `af bitbucket pr reviewers 42`
- **THEN** each reviewer/participant is rendered with their role and approval state

#### Scenario: Show only pending reviewers

- **WHEN** the user runs `af bitbucket pr reviewers 42 --pending`
- **THEN** only participants who have not approved are rendered

### Requirement: Review state in pull request lists

The CLI SHALL show each pull request's review state and open-task count in the `pr list` and `pr mine` tables. It SHALL request `participants` and `reviewers` on the existing list requests through the `fields` partial-response parameter, whose decoded value is `+values.participants,+values.reviewers` with `+` percent-encoded as `%2B`, and SHALL NOT issue any per-pull-request request for this information.

#### Scenario: Review data is requested on the workspace list call

- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** each `GET /workspaces/{ws}/pullrequests/{account}` request carries a `fields` parameter whose decoded value is `+values.participants,+values.reviewers`
- **AND** no per-pull-request request is issued

#### Scenario: Review data is requested on the repository list call

- **WHEN** the user runs `af bitbucket pr list`
- **THEN** the `GET /repositories/{ws}/{repo}/pullrequests` request carries a `fields` parameter whose decoded value is `+values.participants,+values.reviewers`
- **AND** no per-pull-request request is issued

#### Scenario: Approvals exclude the author

- **GIVEN** a pull request approved by two participants and by its own author
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** that row's Review cell shows `✓2`

#### Scenario: Changes requested are shown

- **GIVEN** a pull request with one approval and one participant who requested changes
- **WHEN** the user runs `af bitbucket pr list`
- **THEN** that row's Review cell shows `✓1 ✗1`

#### Scenario: Reviewers who have not responded are pending

- **GIVEN** a pull request with three reviewers, one of whom approved
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** that row's Review cell shows `✓1 ○2`

#### Scenario: Participants who only commented are not pending

- **GIVEN** a pull request with a participant who is not a reviewer and has neither approved nor requested changes
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** that participant is not counted in the Review cell

#### Scenario: No review activity

- **GIVEN** a pull request with no reviewers, no approvals, and no change requests
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** that row's Review cell shows `—`

#### Scenario: Review data unavailable

- **GIVEN** a pull request object returned without a `participants` field
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** that row's Review cell shows `?`

#### Scenario: Open tasks are shown

- **GIVEN** one pull request with `task_count` 2 and another with `task_count` 0
- **WHEN** the user runs `af bitbucket pr list`
- **THEN** the first row's Tasks cell shows `2`
- **AND** the second row's Tasks cell shows `—`

#### Scenario: JSON carries raw review data

- **WHEN** the user runs `af bitbucket pr mine --json`
- **THEN** the output is an array of the raw pull request objects
- **AND** each object includes `participants` and `reviewers` exactly as returned by the API
- **AND** no computed review fields are added

#### Scenario: Review data survives pagination

- **GIVEN** a pull request list that spans two API pages
- **AND** the first page's `next` URL does not carry the `fields` parameter
- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** the second page request carries a `fields` parameter whose decoded value is `+values.participants,+values.reviewers`
- **AND** rows from both pages show their review state

### Requirement: Opt-in merge signals in pull request lists

The CLI SHALL accept `--checks` on `pr list` and `pr mine`. With it, each displayed pull request SHALL also show, in Builds and Conflicts columns, the build state of its head commit and whether it has merge conflicts. Signals SHALL be fetched:

- only when `--checks` is given;
- only with HTTP GET requests;
- only for displayed pull requests whose state is `OPEN`;
- with at most 4 pull requests' signals in flight at once.

A displayed pull request in any other state SHALL show `—` in both columns without any signal request.

#### Scenario: No signal requests without the flag

- **WHEN** the user runs `af bitbucket pr mine`
- **THEN** no `…/statuses` or `…/conflicts` request is issued
- **AND** no Builds or Conflicts column is rendered

#### Scenario: Signals are fetched with the flag

- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** for each listed open pull request `GET …/pullrequests/{id}/statuses` and `GET …/pullrequests/{id}/conflicts` are requested against that pull request's own repository
- **AND** Builds and Conflicts columns are rendered

#### Scenario: Closed pull requests are not checked

- **GIVEN** a listing that contains one `OPEN` and one `MERGED` pull request
- **WHEN** the user runs `af bitbucket pr mine --state ALL --checks`
- **THEN** signals are requested only for the `OPEN` pull request
- **AND** the `MERGED` row shows `—` in its Builds and Conflicts cells
- **AND** no warning is printed for the `MERGED` row

#### Scenario: Only displayed pull requests are checked

- **GIVEN** a repository with open pull requests by several authors
- **WHEN** the user runs `af bitbucket pr list --mine --checks`
- **THEN** signals are requested only for the pull requests authored by the authenticated account

#### Scenario: Limit bounds the checked pull requests

- **WHEN** the user runs `af bitbucket pr mine --limit 5 --checks`
- **THEN** signals are requested for at most 5 pull requests

#### Scenario: Bounded concurrency

- **GIVEN** 10 listed pull requests
- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** signals for at most 4 pull requests are being fetched at any time

#### Scenario: Builds reflect only the head commit

- **GIVEN** a pull request with a `FAILED` status on an earlier commit and a `SUCCESSFUL` status on its source head commit
- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** that row's Builds cell shows `✓ 1 passed`

#### Scenario: A status without a commit does not disable head filtering

- **GIVEN** a pull request with a `FAILED` status on an earlier commit and a `SUCCESSFUL` status that carries no commit
- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** that row's Builds cell shows `✓ 1 passed`

#### Scenario: Failed build on the head commit

- **GIVEN** a pull request whose source head commit has one `FAILED` and one `SUCCESSFUL` status
- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** that row's Builds cell shows `✗ 1 failed`

#### Scenario: Stopped build on the head commit

- **GIVEN** a pull request whose source head commit has one `STOPPED` and one `SUCCESSFUL` status and no `FAILED` status
- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** that row's Builds cell shows `○ 1 stopped`

#### Scenario: Running build on the head commit

- **GIVEN** a pull request whose source head commit has one `INPROGRESS` and one `SUCCESSFUL` status and no `FAILED` or `STOPPED` status
- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** that row's Builds cell shows `⟳ 1 running`

#### Scenario: No builds

- **GIVEN** a pull request with no statuses on its source head commit
- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** that row's Builds cell shows `—`

#### Scenario: Conflicts present

- **GIVEN** the conflicts request for a pull request returns two conflict entries
- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** that row's Conflicts cell shows `✗ 2`

#### Scenario: No conflicts

- **GIVEN** the conflicts request for a pull request returns no entries
- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** that row's Conflicts cell shows `✓ none`

### Requirement: Merge signals never fail the command

The CLI SHALL treat review state, open tasks, and `--checks` signals as informational. The exit code SHALL NOT depend on any pull request's approvals, change requests, open tasks, build state, or conflicts. A signal that cannot be fetched SHALL render as `?` and SHALL NOT fail the command.

#### Scenario: Adverse signals still exit zero

- **GIVEN** a listed pull request with changes requested, open tasks, a failed head-commit build, and conflicts
- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** those signals are rendered
- **AND** the exit code is 0

#### Scenario: Unavailable signal renders as unknown

- **GIVEN** the conflicts request for one listed pull request fails with HTTP 403
- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** that row's Conflicts cell shows `?`
- **AND** every other cell and row is still rendered
- **AND** a warning naming the conflicts signal and HTTP 403 is printed to stderr
- **AND** the exit code is 0

#### Scenario: Repeated failures produce one warning

- **GIVEN** the conflicts request fails with HTTP 401 for 12 listed pull requests
- **WHEN** the user runs `af bitbucket pr mine --checks`
- **THEN** a single stderr warning reports that conflicts were unavailable for 12 pull requests

#### Scenario: Listing errors are unchanged

- **GIVEN** the repository pull request list request fails with HTTP 500
- **WHEN** the user runs `af bitbucket pr list --checks`
- **THEN** the error is printed to stderr
- **AND** no signal request is issued
- **AND** the exit code is 1

### Requirement: Merge signals with JSON output

Combining `--checks` with `--json` SHALL leave the JSON output unchanged and SHALL NOT issue signal requests.

#### Scenario: Checks flag is ignored in JSON mode

- **WHEN** the user runs `af bitbucket pr mine --checks --json`
- **THEN** stdout is the same array of raw pull request objects as without `--checks`
- **AND** no `…/statuses` or `…/conflicts` request is issued
- **AND** a notice that `--checks` has no effect with `--json` is printed to stderr
- **AND** the exit code is 0

### Requirement: Bitbucket body and description from stdin

`--body-file` on `pr comment add`, `pr comment update`, `pr task add` and `pr task update`, and `--description-file` on `pr create` and `pr update`, SHALL accept `-` to read the text from standard input. The text SHALL be sent as typed; Bitbucket renders it as markdown.

The existing rule that an inline flag and its file twin cannot be combined SHALL also apply when the file twin is `-`, and SHALL be checked before standard input is read. A file that does not exist SHALL produce the error `File not found: <path>`.

An inline comment or task body that is empty or only whitespace SHALL be an error, with no request sent. An inline `--description ""` SHALL keep its current meaning: `pr create` sends an empty description, and `pr update` clears the description.

#### Scenario: Comment from a quoted heredoc

- **WHEN** the user runs `af bb pr comment add 42 --body-file - <<'AF_BODY'`, followed by the lines `## Summary`, an empty line, `- First point` and `AF_BODY`
- **THEN** a POST is made with `content.raw` equal to the heredoc body, including its final newline

#### Scenario: Pull request description from stdin

- **WHEN** the user runs `af bb pr create --title "Fix bug" --description-file -` with text on standard input
- **THEN** the request body's description field is the text read from standard input

#### Scenario: Inline body together with stdin is rejected

- **GIVEN** standard input is a pipe carrying text
- **WHEN** the user runs `af bb pr comment add 42 --body "x" --body-file -`
- **THEN** the error `Cannot use both --body and --body-file` is printed
- **AND** standard input is not read
- **AND** the exit code is 1

#### Scenario: Missing body file

- **WHEN** the user runs `af bb pr comment add 42 --body-file missing.md`
- **THEN** the error `File not found: missing.md` is printed
- **AND** the exit code is 1

#### Scenario: Empty stdin creates no task

- **WHEN** the user runs `af bb pr task add 42 --body-file - </dev/null`
- **THEN** an error naming `--body-file` and standard input is printed
- **AND** the exit code is 1
- **AND** no task is created

#### Scenario: Empty inline comment body is rejected

- **WHEN** the user runs `af bb pr comment add 42 --body ""`
- **THEN** an error naming `--body` and saying that it is empty is printed
- **AND** the exit code is 1
- **AND** no request is sent

#### Scenario: Empty inline description clears it on update

- **WHEN** the user runs `af bb pr update 42 --description ""`
- **THEN** a PUT request is made whose description field is the empty string

### Requirement: Strict option checking on Bitbucket pull request prose commands

These subcommands SHALL reject any option that the subcommand and action do not accept, and SHALL reject more positional arguments than they take:

- `pr create` and `pr update`;
- `pr ready` and `pr draft`, which stand for `pr update --ready` and `pr update --draft`;
- `pr comment`, with every action;
- `pr task`, with every action.

The exported `parseArgs` SHALL perform this check, so either error exits with code 1 before any file or standard input is read and before any request is sent. `--json`, `--workspace` and `--repo` SHALL be accepted by all of these subcommands, and `pr create` SHALL accept the branch aliases `--source`, `--src`, `--destination` and `--dest`. Other `af bitbucket` subcommands are not covered by this requirement.

The unknown-option error SHALL name the option and the command, and SHALL list the options the command accepts. When the intent is clear, it SHALL also suggest the intended option:

- a prose flag name that another command uses maps to this command's prose flag or its `-file` twin;
- a near-miss spelling maps to the closest accepted option.

The extra-argument error SHALL name the first unexpected argument. It SHALL say that text containing spaces or apostrophes must be quoted, or passed through the `-file` flag.

#### Scenario: Another command's comment flag is rejected with a hint

- **WHEN** the user runs `af bb pr comment add 42 --add "LGTM"`
- **THEN** an error naming `--add` and suggesting `--body` is printed
- **AND** the exit code is 1
- **AND** no request is sent

#### Scenario: A body flag on pull request creation suggests the description flag

- **WHEN** the user runs `af bb pr create --title "Fix" --body "Details"`
- **THEN** an error naming `--body` and suggesting `--description` is printed
- **AND** the exit code is 1
- **AND** no pull request is created

#### Scenario: An unquoted multi-word body is rejected

- **WHEN** the user runs `af bb pr comment add 42 --body Looks good`
- **THEN** an error naming `good` as an unexpected argument and mentioning quoting is printed
- **AND** the exit code is 1
- **AND** no request is sent

#### Scenario: An option the action does not accept

- **WHEN** the user runs `af bb pr update 42 --close-source`
- **THEN** an error naming `--close-source` and `pr update` is printed
- **AND** the exit code is 1

#### Scenario: A draft alias rejects update options

- **WHEN** the user runs `af bb pr ready 42 --title "New title"`
- **THEN** an error naming `--title` and `pr ready` is printed
- **AND** the exit code is 1
- **AND** no request is sent

#### Scenario: Global options and branch aliases are accepted

- **WHEN** the user runs `af bb pr create --title T --src feature/x --dest main --workspace ws --repo r --json`
- **THEN** no option error is reported
- **AND** the pull request is created from `feature/x` into `main` in `ws/r`

### Requirement: Bitbucket options accept `--name=value`

The `af bitbucket` argument parser SHALL accept `--<name>=<value>` as equivalent to `--<name> <value>` for every option that takes a value, on every subcommand, including the branch aliases and repeatable options. It SHALL split the argument at the first `=`, so the value MAY be empty and MAY itself contain `=`. A boolean option written with `=` SHALL be rejected with an error saying that the option takes no value.

#### Scenario: Inline body with an equals sign

- **WHEN** the user runs `af bb pr comment add 42 --body="LGTM"`
- **THEN** a POST is made with body `{content: {raw: "LGTM"}}`

#### Scenario: Branch alias with an equals sign

- **WHEN** the user runs `af bb pr create --title T --src=feature/x`
- **THEN** the source branch in the request body is `feature/x`

#### Scenario: Repeatable option with an equals sign

- **WHEN** the user runs `af bb pipeline trigger --branch main --var=FOO=bar`
- **THEN** the pipeline variables contain `FOO` with the value `bar`

#### Scenario: Boolean option with a value is rejected

- **WHEN** the user runs `af bb pr create --title T --draft=true`
- **THEN** an error saying that `--draft` takes no value is printed
- **AND** the exit code is 1

### Requirement: Bitbucket help documents multi-line input

`af bitbucket --help`, `af bitbucket -h`, `af bb --help`, `af help bitbucket`, `af help bb`, `af bitbucket help` and `af bitbucket` with no arguments SHALL all print the same full Bitbucket reference. The reference SHALL:

- document that `--body-file` and `--description-file` take a path, or `-` for standard input;
- say that the text is sent as typed and that Bitbucket renders it as markdown;
- explain that `\n` inside a quoted argument is not a newline;
- show a multi-line example that feeds a quoted heredoc to `--body-file -`, printed so that each line starts in the first column.

#### Scenario: The alias help flag prints the full reference

- **WHEN** the user runs `af bb --help`
- **THEN** the output is identical to the output of `af help bitbucket`
- **AND** it lists the `pr comment` and `pr task` subcommands

#### Scenario: Help for the alias prints the full reference

- **WHEN** the user runs `af help bb`
- **THEN** the output is identical to the output of `af help bitbucket`

#### Scenario: Multi-line example can be copied as printed

- **WHEN** the user runs `af help bitbucket`
- **THEN** the output contains these consecutive lines, each starting in the first column: `af bb pr comment add 42 --body-file - <<'AF_BODY'`, `## Summary`, an empty line, `- First point` and `AF_BODY`

### Requirement: Pull request draft lifecycle commands

`af bitbucket pr ready <id>` SHALL behave as `af bitbucket pr update <id> --ready`, and `af bitbucket pr draft <id>` SHALL behave as `af bitbucket pr update <id> --draft`. That covers the fetch before the write, the not-open error, the notice when the pull request is already in the requested state, the preserved fields, and the output. Both commands SHALL take exactly one positional argument, the pull request id, and SHALL accept only the global options `--json`, `--workspace` and `--repo`.

#### Scenario: Mark a draft ready

- **GIVEN** pull request 42 is an open draft
- **WHEN** the user runs `af bb pr ready 42`
- **THEN** a PUT with `draft: false` is made to pull request 42
- **AND** the updated pull request is printed

#### Scenario: Reviewers survive marking a draft ready

- **GIVEN** pull request 42 is an open draft with reviewers `a1` and `a2`
- **AND** every PUT resends the current value of each field the user does not change
- **WHEN** the user runs `af bb pr ready 42`
- **THEN** the PUT preserves reviewers `a1` and `a2` by resending them, together with the current title and description

#### Scenario: Move back to draft

- **GIVEN** pull request 42 is open and is not a draft
- **WHEN** the user runs `af bb pr draft 42`
- **THEN** a PUT with `draft: true` is made to pull request 42

#### Scenario: Already a draft

- **GIVEN** pull request 42 is an open draft
- **WHEN** the user runs `af bb pr draft 42`
- **THEN** a notice that pull request 42 is already a draft is printed
- **AND** no PUT is made
- **AND** the exit code is 0

#### Scenario: Pull request id is required

- **WHEN** the user runs `af bb pr ready`
- **THEN** an error saying that a pull request id is required is printed
- **AND** no request is sent
- **AND** the exit code is 1

#### Scenario: JSON output

- **GIVEN** pull request 42 is an open draft
- **WHEN** the user runs `af bb pr ready 42 --json`
- **THEN** the raw pull request returned by the PUT is printed as JSON

### Requirement: Draft state in pull request lists

The `pr list` and `pr mine` tables SHALL show the State cell of a draft pull request as its state followed by ` (draft)`, for example `OPEN (draft)`. That is the wording `pr get` uses.

Both commands SHALL accept `--draft`, which lists only drafts, and `--ready`, which lists only pull requests that are not drafts. The two flags SHALL be mutually exclusive.

The filter SHALL be sent in the `q` query parameter as the clause `draft=true` or `draft=false`. The clauses of `q` SHALL be joined with ` AND `, in this order: the state clause (see "State filter together with a query filter"), the `--author` clause of `pr list`, the draft clause. The filter SHALL be set on every page request, including requests that follow a `next` URL. It SHALL apply before `--mine`, `--limit`, `--checks` and `--json` see the results, and SHALL issue no additional requests.

#### Scenario: Drafts are marked in pr list

- **GIVEN** the repository has open pull request 7, which is a draft, and open pull request 8, which is not
- **WHEN** the user runs `af bb pr list`
- **THEN** the State cell of pull request 7 is `OPEN (draft)`
- **AND** the State cell of pull request 8 is `OPEN`

#### Scenario: Drafts are marked in pr mine

- **GIVEN** one of the authenticated account's open pull requests is a draft
- **WHEN** the user runs `af bb pr mine`
- **THEN** that row's State cell is `OPEN (draft)`

#### Scenario: Only drafts

- **WHEN** the user runs `af bb pr list --draft`
- **THEN** the `GET /repositories/{ws}/{repo}/pullrequests` request carries a `q` parameter whose decoded value is `state="OPEN" AND draft=true`

#### Scenario: Only pull requests that are ready

- **WHEN** the user runs `af bb pr mine --ready`
- **THEN** each `GET /workspaces/{ws}/pullrequests/{account}` request carries a `q` parameter whose decoded value is `state="OPEN" AND draft=false`

#### Scenario: Draft filter combined with the author filter

- **WHEN** the user runs `af bb pr list --author alice --draft`
- **THEN** the `q` parameter's decoded value is `state="OPEN" AND author.nickname="alice" AND draft=true`

#### Scenario: Draft filter survives pagination

- **GIVEN** the results span two pages
- **AND** the first page's `next` URL carries no `q` parameter
- **WHEN** the user runs `af bb pr list --draft`
- **THEN** the request for the second page also carries a `q` parameter whose decoded value is `state="OPEN" AND draft=true`

#### Scenario: Limit counts only matching pull requests

- **WHEN** the user runs `af bb pr mine --draft --limit 2`
- **THEN** each request carries a `q` parameter whose decoded value is `state="OPEN" AND draft=true`
- **AND** at most two pull requests are printed

#### Scenario: Draft and ready filters are mutually exclusive

- **WHEN** the user runs `af bb pr list --draft --ready`
- **THEN** an error naming the conflict is printed
- **AND** no request is sent
- **AND** the exit code is 1

### Requirement: Merging a draft pull request

When the merge request of `pr merge` fails, the CLI SHALL fetch the pull request. If it is a draft, the CLI SHALL print Bitbucket's error, then an error saying that the pull request is a draft and cannot be merged, suggesting `af bb pr ready <id>`, and SHALL exit with code 1. If the fetch fails or the pull request is not a draft, the merge failure SHALL be reported as before. A successful merge SHALL make no request besides the merge request.

#### Scenario: Merging a draft suggests marking it ready

- **GIVEN** pull request 42 is an open draft
- **AND** Bitbucket rejects the merge request
- **WHEN** the user runs `af bb pr merge 42`
- **THEN** Bitbucket's error message is printed
- **AND** an error saying that pull request 42 is a draft and suggesting `af bb pr ready 42` is printed
- **AND** the exit code is 1

#### Scenario: Other merge failures are reported as before

- **GIVEN** pull request 42 is open and is not a draft
- **AND** Bitbucket rejects the merge request
- **WHEN** the user runs `af bb pr merge 42`
- **THEN** only Bitbucket's error message is printed
- **AND** the exit code is 1

#### Scenario: A successful merge makes no extra request

- **WHEN** the user runs `af bb pr merge 42` and Bitbucket accepts the merge
- **THEN** the merge request is the only request made

### Requirement: Bitbucket help documents draft pull requests

The full Bitbucket reference, printed by `af help bitbucket` and the equivalent help forms, SHALL:

- list `pr ready <id>` and `pr draft <id>`;
- show `[--ready | --draft]` on `pr update` and `[--draft | --ready]` on `pr list` and `pr mine`;
- say that reviewers on a draft are not notified until it is marked ready, and that a draft cannot be merged.

#### Scenario: Help lists the draft commands

- **WHEN** the user runs `af help bitbucket`
- **THEN** the output lists `pr ready <id>` and `pr draft <id>`
- **AND** it says that reviewers on a draft are notified only when it is marked ready

### Requirement: Bitbucket errors include per-field details

When a Bitbucket API request fails with Bitbucket's error envelope (`{"type": "error", "error": {"message": …, "fields": {…}}}`), the reported error message SHALL be Bitbucket's `message`, followed by one `field: detail` line for each entry of `fields`, where `detail` joins that field's messages with `; `. A line that the message already contains SHALL be left out. An envelope without `fields` SHALL be reported as its `message` alone.

#### Scenario: Field errors follow the message

- **GIVEN** Bitbucket rejects a request with HTTP 400 and the error `{"message": "Bad request", "fields": {"reviewers": ["Malformed reviewers list"]}}`
- **WHEN** the CLI reports the error
- **THEN** the message is `Bad request`, followed by the line `reviewers: Malformed reviewers list`

#### Scenario: A field error the message repeats is not duplicated

- **GIVEN** Bitbucket's error message is `reviewers: Malformed reviewers list`, and its `fields` hold `{"reviewers": ["Malformed reviewers list"]}`
- **WHEN** the CLI reports the error
- **THEN** the message is `reviewers: Malformed reviewers list`, once

#### Scenario: The reviewers hint sees field errors

- **GIVEN** pull request 42 is open
- **AND** Bitbucket rejects the PUT with HTTP 400, the message `Bad request`, and `fields` holding `{"reviewers": ["Malformed reviewers list"]}`
- **WHEN** the user runs `af bitbucket pr update 42 --title "New title"`
- **THEN** the error, including the line `reviewers: Malformed reviewers list`, is printed
- **AND** the hint to pass `--reviewers` explicitly, or to remove the inactive reviewer in Bitbucket, is printed
- **AND** the exit code is 1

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

### Requirement: Repository download listing and deletion

The CLI SHALL list the files in the resolved repository's Downloads with `af bitbucket downloads list`, and SHALL delete one or more of them by name with `af bitbucket downloads delete <name>...`. `download` SHALL be accepted as an alias of `downloads`. Each action SHALL reject unknown options.

#### Scenario: List downloads

- **WHEN** the user runs `af bitbucket downloads list`
- **THEN** every page of `…/downloads` is fetched
- **AND** each download is rendered with its name, size, download count, upload date and uploader

#### Scenario: Delete downloads

- **WHEN** the user runs `af bitbucket downloads delete a.zip "b c.zip"`
- **THEN** a DELETE is made to `…/downloads/a.zip` and to `…/downloads/b%20c.zip`
- **AND** a confirmation is printed for each

#### Scenario: Free-plan workspace

- **WHEN** Bitbucket answers a Downloads request with HTTP 402
- **THEN** an error says that repository Downloads need a Standard or Premium plan
- **AND** the exit code is 1

### Requirement: Repository download retrieval

The CLI SHALL download repository files with `af bitbucket downloads get [<name>...] [--name PATTERN] [--out <dir|->] [--force]`, selecting every download when no name is given. A name that is not in the listing, or a pattern that matches nothing, SHALL be an error before any file is downloaded. The destination options SHALL behave as for `af jira download`. Credentials SHALL be sent only to the Bitbucket API origin.

#### Scenario: Get one download

- **WHEN** the user runs `af bitbucket downloads get report-42.zip`
- **THEN** the file is written to a new folder in the OS temporary directory
- **AND** its absolute path is printed

#### Scenario: Get by pattern into a directory

- **WHEN** the user runs `af bitbucket downloads get --name 'report-*.zip' --out ./reports`
- **THEN** only the downloads whose name matches are written to `./reports`

#### Scenario: Unknown name

- **WHEN** the user runs `af bitbucket downloads get nope.zip` and no download has that name
- **THEN** an error names `nope.zip` and lists the downloads
- **AND** nothing is downloaded
- **AND** the exit code is 1

#### Scenario: No downloads

- **WHEN** the user runs `af bitbucket downloads get` and the repository has none
- **THEN** a notice is printed on standard error
- **AND** the exit code is 0

### Requirement: Repository download upload

The CLI SHALL upload files to the repository's Downloads with `af bitbucket downloads upload <file>... [--as NAME]`, one multipart POST with a `files` field per file. A file SHALL be stored under its base name, or under `--as` when exactly one file is given. Before any request, the CLI SHALL check that every path is a regular file and that no two files get the same name.

#### Scenario: Upload under another name

- **WHEN** the user runs `af bitbucket downloads upload out/report.zip --as report-42.zip`
- **THEN** the file is posted as `report-42.zip`
- **AND** a confirmation with the name and size is printed

#### Scenario: Missing file

- **WHEN** the user runs `af bitbucket downloads upload a.zip missing.zip` and `missing.zip` does not exist
- **THEN** an error names `missing.zip`
- **AND** no file is uploaded

#### Scenario: --as with several files

- **WHEN** the user runs `af bitbucket downloads upload a.zip b.zip --as c.zip`
- **THEN** an error says that `--as` names one file
- **AND** no file is uploaded

### Requirement: State filter together with a query filter

Bitbucket ignores the `state` parameter of a pull request list when the request carries `q`. Whenever `pr list` or `pr mine` sends a `q` filter, the CLI SHALL also write the state filter into `q`, as its first clause, joined with ` AND `: `state="<STATE>"` for one state, the four states joined with ` OR ` in parentheses for `--state ALL`. The `state` parameters SHALL still be sent. Without a `q` filter, no `q` parameter SHALL be sent.

#### Scenario: Ready filter keeps the state

- **GIVEN** a repository with open and merged pull requests, none of them drafts
- **WHEN** the user runs `af bb pr list --state OPEN --ready`
- **THEN** the request carries a `q` parameter whose decoded value is `state="OPEN" AND draft=false`
- **AND** the request carries `state=OPEN`
- **AND** only the open pull requests are listed

#### Scenario: A state other than OPEN

- **WHEN** the user runs `af bb pr list --state MERGED --draft`
- **THEN** the `q` parameter's decoded value is `state="MERGED" AND draft=true`

#### Scenario: Author filter keeps the state

- **WHEN** the user runs `af bb pr list --state DECLINED --author alice`
- **THEN** the `q` parameter's decoded value is `state="DECLINED" AND author.nickname="alice"`

#### Scenario: All states with a query filter

- **WHEN** the user runs `af bb pr list --state ALL --ready`
- **THEN** the `q` parameter's decoded value is `(state="OPEN" OR state="MERGED" OR state="DECLINED" OR state="SUPERSEDED") AND draft=false`
- **AND** the request carries a `state` parameter for each of the four states

#### Scenario: Workspace listing keeps the state

- **WHEN** the user runs `af bb pr mine --state MERGED --ready`
- **THEN** each `GET /workspaces/{ws}/pullrequests/{account}` request carries a `q` parameter whose decoded value is `state="MERGED" AND draft=false`

#### Scenario: Later pages keep the state

- **GIVEN** the results span two pages
- **AND** the first page's `next` URL carries no `q` parameter
- **WHEN** the user runs `af bb pr list --state MERGED --ready`
- **THEN** the request for the second page carries a `q` parameter whose decoded value is `state="MERGED" AND draft=false`

#### Scenario: No query filter, no q parameter

- **WHEN** the user runs `af bb pr list --state MERGED`
- **THEN** the request carries `state=MERGED` and no `q` parameter

### Requirement: Merge signals for a single pull request

The CLI SHALL accept `--checks` on `pr get`. With it, for an `OPEN` pull request, the CLI SHALL also fetch that pull request's build statuses and the first page of its conflicts, with HTTP GET requests only, and SHALL show `Builds` and `Conflicts` rows in the cell text of the lists' `--checks` columns. In any other state both rows SHALL show `—` and no signal request SHALL be made. Without `--checks`, `pr get` SHALL be unchanged.

#### Scenario: Signals of an open pull request

- **GIVEN** open pull request 42 whose head commit has one `FAILED` status and whose conflicts request returns two entries
- **WHEN** the user runs `af bb pr get 42 --checks`
- **THEN** `GET …/pullrequests/42`, `GET …/pullrequests/42/statuses` and `GET …/pullrequests/42/conflicts` are requested
- **AND** the output has a Builds row reading `✗ 1 failed` and a Conflicts row reading `✗ 2`

#### Scenario: Only this pull request is checked

- **GIVEN** a repository with eight open pull requests
- **WHEN** the user runs `af bb pr get 42 --checks`
- **THEN** no request names any other pull request
- **AND** no pull request list is requested

#### Scenario: No conflicts

- **GIVEN** the conflicts request for open pull request 42 returns no entries
- **WHEN** the user runs `af bb pr get 42 --checks`
- **THEN** the Conflicts row reads `✓ none`
- **AND** no Conflicts section is printed

#### Scenario: Closed pull request is not checked

- **GIVEN** pull request 42 is `MERGED`
- **WHEN** the user runs `af bb pr get 42 --checks`
- **THEN** no `…/statuses` or `…/conflicts` request is issued
- **AND** the Builds and Conflicts rows read `—`

#### Scenario: Without the flag

- **WHEN** the user runs `af bb pr get 42`
- **THEN** only `GET …/pullrequests/42` is requested
- **AND** the output has no Builds or Conflicts row

### Requirement: Conflicting paths of a single pull request

When `pr get --checks` finds conflicts, the CLI SHALL list them in a Conflicts section, one path per line, with the scenario or message Bitbucket gives for it when there is one. A path SHALL be printed so that it cannot break the surrounding markup. When more conflicts exist than the fetched page holds, the section SHALL say so.

#### Scenario: Paths are listed

- **GIVEN** the conflicts request for open pull request 42 returns entries for `src/a.ts` and `README.md`
- **WHEN** the user runs `af bb pr get 42 --checks`
- **THEN** a Conflicts section lists `src/a.ts` and `README.md`, each on its own line

#### Scenario: More conflicts than one page

- **GIVEN** the conflicts page has a `next` link and no `size`
- **WHEN** the user runs `af bb pr get 42 --checks`
- **THEN** the Conflicts row ends with `+`
- **AND** the Conflicts section says that more conflicts exist

### Requirement: Single pull request merge signals in JSON

`pr get <id> --checks --json` SHALL print the raw pull request object with one added member, `checks`. For an `OPEN` pull request it SHALL hold `builds` (`state`, `count`, and the raw head-commit `statuses`) and `conflicts` (`count`, `more`, and the raw `values`); a signal that could not be fetched SHALL be `{ "error": { "status", "message" } }` instead. For any other state `checks` SHALL be `null`. Without `--checks`, the JSON SHALL have no `checks` member.

#### Scenario: JSON with signals

- **GIVEN** open pull request 42 whose head commit has one `SUCCESSFUL` status and whose conflicts request returns one entry for `src/a.ts`
- **WHEN** the user runs `af bb pr get 42 --checks --json`
- **THEN** stdout is one JSON object whose `id` is 42
- **AND** its `checks.builds` has `state` `passed`, `count` 1 and one entry in `statuses`
- **AND** its `checks.conflicts` has `count` 1, `more` false and one entry in `values` whose `path` is `src/a.ts`

#### Scenario: JSON for a closed pull request

- **GIVEN** pull request 42 is `DECLINED`
- **WHEN** the user runs `af bb pr get 42 --checks --json`
- **THEN** the object's `checks` member is `null`

#### Scenario: JSON without the flag is unchanged

- **WHEN** the user runs `af bb pr get 42 --json`
- **THEN** stdout is the raw pull request object, with no `checks` member

### Requirement: Single pull request merge signals never fail the command

The signals of `pr get --checks` SHALL be informational. The exit code SHALL NOT depend on the build state or the conflicts. A signal that cannot be fetched SHALL render as `?`, SHALL be reported in a warning on stderr that names the signal and the cause, and SHALL NOT fail the command. A failure to fetch the pull request itself SHALL fail the command as without `--checks`, with no signal request.

#### Scenario: Conflicts and a failed build still exit zero

- **GIVEN** open pull request 42 with a failed head-commit build and two conflicts
- **WHEN** the user runs `af bb pr get 42 --checks`
- **THEN** both are rendered
- **AND** the exit code is 0

#### Scenario: Unavailable signal

- **GIVEN** the conflicts request for open pull request 42 fails with HTTP 403
- **WHEN** the user runs `af bb pr get 42 --checks`
- **THEN** the Conflicts row reads `?`
- **AND** the Builds row is still rendered
- **AND** a warning naming the conflicts signal and HTTP 403 is printed to stderr
- **AND** the exit code is 0

#### Scenario: Unavailable signal in JSON

- **GIVEN** the conflicts request for open pull request 42 fails with HTTP 403
- **WHEN** the user runs `af bb pr get 42 --checks --json`
- **THEN** `checks.conflicts` is an object with an `error` member whose `status` is 403
- **AND** stdout is valid JSON
- **AND** the exit code is 0

#### Scenario: Pull request not found

- **GIVEN** pull request 999 does not exist
- **WHEN** the user runs `af bb pr get 999 --checks`
- **THEN** the error is printed and the exit code is 1
- **AND** no `…/statuses` or `…/conflicts` request is issued
