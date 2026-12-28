# http-request-log Specification

## Purpose

Lets a user measure how many HTTP requests af sends, per call and over time, by writing an opt-in log with one line per request and nothing secret in it.

## Requirements

### Requirement: Request log is opt-in through AF_REQUEST_LOG

When the environment variable `AF_REQUEST_LOG` holds a non-empty value, the CLI SHALL treat it as a file path and append one line to that file for every HTTP request it sends, creating the file when it does not exist. A relative path SHALL be resolved against the working directory. The variable SHALL be read from the process environment only: a value in the `.env` file of the working directory SHALL be ignored, so that a checkout cannot choose a file for af to write. When it is unset or empty, the CLI SHALL write no log.

#### Scenario: Requests are logged

- **GIVEN** `AF_REQUEST_LOG` is the path of a file that does not exist
- **WHEN** the user runs an af command that sends three HTTP requests
- **THEN** the file exists and holds three lines

#### Scenario: Lines are appended

- **GIVEN** `AF_REQUEST_LOG` names a file that already holds five lines
- **WHEN** the user runs an af command that sends two HTTP requests
- **THEN** the file holds seven lines, the first five unchanged

#### Scenario: Variable in .env is ignored

- **GIVEN** the `.env` file in the working directory sets `AF_REQUEST_LOG`
- **AND** the variable is not set in the environment
- **WHEN** the user runs an af command that sends an HTTP request
- **THEN** no log file is written
- **AND** the command's output and exit code are the same as without that line

#### Scenario: Off by default

- **GIVEN** `AF_REQUEST_LOG` is not set
- **WHEN** the user runs an af command that sends HTTP requests
- **THEN** no log file is written

#### Scenario: Empty value

- **GIVEN** `AF_REQUEST_LOG` is set to an empty string
- **WHEN** the user runs an af command that sends HTTP requests
- **THEN** no log file is written

### Requirement: Every request af sends is logged

The log SHALL cover every HTTP request af itself sends, for every command and every server: each page of a paginated listing, each retry, each hop of a download, and uploads. A request that gets no response SHALL be logged too. Requests made by other programs that af starts are outside the log.

#### Scenario: One line per page

- **GIVEN** `AF_REQUEST_LOG` is set
- **AND** a Bitbucket listing spans three pages
- **WHEN** the user runs the command that lists it
- **THEN** the log gains three lines for that listing

#### Scenario: Retries are logged

- **GIVEN** `AF_REQUEST_LOG` is set
- **AND** a Jira GET is answered 429 and then 200
- **WHEN** the user runs the command
- **THEN** the log gains one line with status `429` and one with status `200`

#### Scenario: Request without a response

- **GIVEN** `AF_REQUEST_LOG` is set
- **AND** the server cannot be reached
- **WHEN** the user runs a command that sends a request to it
- **THEN** the log gains a line whose status field is `ERR`
- **AND** the command reports the error as it does without the log

### Requirement: Request log line format

Each line SHALL hold six fields separated by single spaces, in this order: the time the request was sent (ISO 8601, UTC, milliseconds); the method in upper case; the HTTP status, or `ERR` when there was no response; the time until the response headers arrived, as whole milliseconds followed by `ms`; the host, with the port when the URL has one; and the path as sent. Each line SHALL end with a newline.

#### Scenario: A successful GET

- **GIVEN** `AF_REQUEST_LOG` is set
- **WHEN** af sends `GET https://api.bitbucket.org/2.0/user` and receives 200
- **THEN** the logged line matches `<time> GET 200 <n>ms api.bitbucket.org /2.0/user`
- **AND** `<time>` has the form `2026-12-28T10:15:02.123Z`

#### Scenario: Method and status of a write

- **GIVEN** `AF_REQUEST_LOG` is set
- **WHEN** af sends a POST that is answered 201
- **THEN** the line's method field is `POST` and its status field is `201`

#### Scenario: Host with a port

- **GIVEN** `AF_REQUEST_LOG` is set
- **WHEN** af sends a request to `http://localhost:8080/api/json`
- **THEN** the line's host field is `localhost:8080`

### Requirement: Followed redirects are logged as two lines

When a request is answered with a redirect that af follows automatically, the log SHALL hold two lines for it: one for the requested URL with the status field `3xx` and the duration field `-`, and one for the URL that finally answered, with its status and the total duration. A redirect chain with more than one hop is logged as these same two lines.

#### Scenario: Pull request conflicts

- **GIVEN** `AF_REQUEST_LOG` is set
- **AND** `GET …/pullrequests/4/conflicts` redirects to `…/file-conflicts/<spec>`, which answers 200
- **WHEN** af requests the conflicts
- **THEN** the log gains a line with status `3xx` whose path ends in `/pullrequests/4/conflicts`
- **AND** then a line with status `200` whose path contains `/file-conflicts/`

#### Scenario: No redirect

- **GIVEN** `AF_REQUEST_LOG` is set
- **WHEN** af sends a request that is answered directly
- **THEN** the log gains exactly one line for it

### Requirement: The request log holds no secrets

A log line SHALL NOT contain the URL's query string, fragment or user information, any request or response header, or any part of a request or response body.

#### Scenario: Query string is dropped

- **GIVEN** `AF_REQUEST_LOG` is set
- **WHEN** af sends `GET https://api.bitbucket.org/2.0/repositories/ws/repo/pullrequests?state=OPEN&q=draft%3Dfalse`
- **THEN** the line's path field is `/2.0/repositories/ws/repo/pullrequests`
- **AND** the line contains neither `state` nor `draft`

#### Scenario: Pre-signed download URL

- **GIVEN** `AF_REQUEST_LOG` is set
- **WHEN** af downloads an attachment from a pre-signed URL whose query string carries a signature
- **THEN** the signature does not appear in the log

#### Scenario: Credentials are not logged

- **GIVEN** `AF_REQUEST_LOG` is set and af authenticates with an API token
- **WHEN** af sends any request
- **THEN** neither the token nor the `Authorization` header value appears in the log

### Requirement: The request log never changes a command's result

With the log on, a command's stdout, its `--json` output and its exit code SHALL be the same as with the log off. When a log line cannot be written, the CLI SHALL print one warning on stderr that names the path and the cause, SHALL stop logging for the rest of that run, and SHALL NOT fail the command.

#### Scenario: Output is unchanged

- **GIVEN** an af command that prints JSON
- **WHEN** the user runs it with and without `AF_REQUEST_LOG`
- **THEN** stdout and the exit code are the same in both runs

#### Scenario: Log cannot be written

- **GIVEN** `AF_REQUEST_LOG` names a path inside a directory that does not exist
- **WHEN** the user runs an af command that sends three HTTP requests
- **THEN** exactly one warning naming that path is printed to stderr
- **AND** the command's stdout and exit code are the same as without the variable
