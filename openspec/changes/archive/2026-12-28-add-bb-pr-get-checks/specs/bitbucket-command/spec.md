# Spec Delta

## ADDED Requirements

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
