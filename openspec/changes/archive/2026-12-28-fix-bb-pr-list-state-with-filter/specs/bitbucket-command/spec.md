# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
