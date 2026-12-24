# credentials-file Specification

## Purpose

Let the service commands (Jira, Confluence, Bitbucket, Jenkins, SonarQube) read their credentials from a per-user file that only its owner can read, instead of the environment, so that tokens stay out of the environment that AI agents and child processes can read, and a token is only ever sent to the site named next to it.

## Requirements

### Requirement: Credentials file location

The CLI SHALL look for the credentials file at `$AF_CREDENTIALS_FILE` when it is set, else at `$XDG_CONFIG_HOME/artifex/credentials.env` when `XDG_CONFIG_HOME` is an absolute path, else at `~/.config/artifex/credentials.env`. The file SHALL use the same `KEY=value` format and variable names as the environment.

#### Scenario: No credentials file

- **GIVEN** `AF_CREDENTIALS_FILE` is not set
- **AND** no file exists at the default path
- **WHEN** a service command runs
- **THEN** it reads its credentials from the environment, as before

#### Scenario: AF_CREDENTIALS_FILE names a missing file

- **GIVEN** `AF_CREDENTIALS_FILE` is set to a path where no file exists
- **WHEN** a service command runs
- **THEN** it fails with an error naming the path

### Requirement: Credentials file permissions

On POSIX systems, the CLI SHALL refuse a credentials file that the group or other users can read or write, that is not owned by the current user, or that is not a regular file. The error SHALL name the file and, for permissions, the `chmod 600` command that fixes it. A symbolic link SHALL be judged by its target. On Windows these checks SHALL NOT run, since the file is protected by the user profile's access control lists.

#### Scenario: World-readable file

- **GIVEN** the credentials file has mode `644`
- **WHEN** a service command runs
- **THEN** it fails with an error that names the mode and `chmod 600 <path>`
- **AND** no request is sent

#### Scenario: Owner-only file

- **GIVEN** the credentials file has mode `600` or `400` and is owned by the current user
- **WHEN** a service command runs
- **THEN** the file is read

### Requirement: Credentials file values stay out of the environment

The CLI SHALL NOT copy values from the credentials file into `process.env`. Commands the CLI starts, such as the `af stop-hook` command, SHALL NOT receive them.

#### Scenario: Child process environment

- **GIVEN** the credentials file sets `ATLASSIAN_API_TOKEN`
- **WHEN** an Atlassian command has run and af starts a child process
- **THEN** the child's environment does not contain the token

### Requirement: Each service resolved from one source

The CLI SHALL resolve each service's credentials as a whole. When the credentials file sets the service's token (`ATLASSIAN_API_TOKEN` or `JIRA_API_TOKEN`, `BITBUCKET_API_TOKEN` or `BITBUCKET_APP_PASSWORD`, `JENKINS_API_TOKEN`, `SONAR_TOKEN`), every value of that service, including its base URL and user name, SHALL come from the file, and the environment and `./.env` SHALL be ignored for that service. Otherwise the service SHALL be read from the environment. Within a source, the preferred variable name SHALL win over its legacy fallbacks, and an empty value SHALL count as unset.

#### Scenario: Environment cannot redirect a token from the file

- **GIVEN** the credentials file sets `ATLASSIAN_BASE_URL`, `ATLASSIAN_EMAIL` and `ATLASSIAN_API_TOKEN`
- **AND** the environment sets `ATLASSIAN_BASE_URL=https://other.example`
- **WHEN** a Jira command runs
- **THEN** the request goes to the base URL from the file

#### Scenario: Value missing from the file

- **GIVEN** the credentials file sets `ATLASSIAN_API_TOKEN` but not `ATLASSIAN_BASE_URL`
- **AND** the environment sets `ATLASSIAN_BASE_URL`
- **WHEN** a Jira command runs
- **THEN** it fails with an error saying the file sets the token but not `ATLASSIAN_BASE_URL`

#### Scenario: Service not in the file

- **GIVEN** the credentials file has no Jenkins token
- **AND** the environment sets the `JENKINS_*` variables
- **WHEN** a Jenkins command runs
- **THEN** it uses the environment values

#### Scenario: Sonar host with a token from the file

- **GIVEN** the credentials file sets `SONAR_TOKEN` but not `SONAR_BASE_URL`
- **AND** `sonar-project.properties` sets `sonar.host.url`
- **WHEN** an `af sonar` command runs
- **THEN** it fails with an error saying `SONAR_BASE_URL` is not set in the file

#### Scenario: Bitbucket user name from the file

- **GIVEN** the credentials file sets `BITBUCKET_API_TOKEN` and `ATLASSIAN_EMAIL` but not `BITBUCKET_USERNAME`
- **WHEN** a Bitbucket command runs
- **THEN** it authenticates with the file's `ATLASSIAN_EMAIL` as the user name

### Requirement: Credential status command

The CLI SHALL provide `af auth status [--json]`, which shows the credentials file path and whether it was found, and for each service its source (`file`, `env` or `none`) and whether each variable is set, naming the fallback variable a value came from. It SHALL NOT print any credential value. It SHALL exit 1 when the credentials file cannot be used, and 0 otherwise.

#### Scenario: Status never prints values

- **GIVEN** credentials are set in the file and in the environment
- **WHEN** the user runs `af auth status`
- **THEN** the output lists sources and set or not set per variable
- **AND** contains no token, user name or base URL

#### Scenario: Unsafe file

- **GIVEN** the credentials file has mode `640`
- **WHEN** the user runs `af auth status`
- **THEN** the error names `chmod 600`
- **AND** the exit code is 1
