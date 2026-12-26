# credentials-file Specification

## Purpose

Let the service commands (Jira, Confluence, Bitbucket, Jenkins, SonarQube) read credentials from a per-user file that only its owner can read, for every variable the environment does not set. Tokens kept there stay out of the environment and out of the project directory, where AI agents and child processes can read them. The environment keeps working as before and takes precedence.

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

### Requirement: Default credentials file that cannot be opened

When the credentials file at the default path cannot be opened because the process lacks permission (for example, the home directory belongs to another user, or a sandbox hides the file), the CLI SHALL treat the file as absent and read the environment only. An error about a value that is not set SHALL then also say that the file was not read, and why. When `AF_CREDENTIALS_FILE` names a file that cannot be opened, the CLI SHALL fail.

#### Scenario: Home directory of another user

- **GIVEN** `AF_CREDENTIALS_FILE` is not set
- **AND** the process may not enter the directory of the default path
- **AND** the environment sets the `JENKINS_*` variables
- **WHEN** a Jenkins command runs
- **THEN** it uses the environment values

#### Scenario: Value missing while the file is unreadable

- **GIVEN** the default credentials file exists but the process may not open it
- **AND** the environment does not set `JENKINS_BASE_URL`
- **WHEN** a Jenkins command runs
- **THEN** the error says `JENKINS_BASE_URL` is not set
- **AND** says the credentials file was not read, with the reason

### Requirement: Credentials file permissions

On POSIX systems, the CLI SHALL refuse a credentials file that the group or other users can read or write, that is not owned by the current user, or that is not a regular file. The error SHALL name the file and, for permissions, the `chmod 600` command that fixes it. A symbolic link SHALL be judged by its target. On Windows these checks SHALL NOT run, since the file is protected by the user profile's access control lists.

#### Scenario: World-readable file

- **GIVEN** the credentials file has mode `644`
- **WHEN** a service command runs
- **THEN** it fails with an error that names the mode and `chmod 600 <path>`
- **AND** no request is sent

#### Scenario: World-readable file with a complete environment

- **GIVEN** the credentials file has mode `644`
- **AND** the environment sets every variable of the service
- **WHEN** a command of that service runs
- **THEN** it still fails with the `chmod 600` error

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

### Requirement: The environment takes precedence

The CLI SHALL resolve each variable from the environment (including `./.env`), and from the credentials file only when the environment does not set it. An empty value SHALL count as unset in both places. Where a value has a preferred variable name and fallback names (`ATLASSIAN_*` before `JIRA_*`, `BITBUCKET_API_TOKEN` before `BITBUCKET_APP_PASSWORD`, `BITBUCKET_USERNAME` before `ATLASSIAN_EMAIL` and `JIRA_EMAIL`), the CLI SHALL try the preferred name in the environment and then in the file before it tries a fallback name. A setup that sets everything in the environment SHALL behave as it did before the credentials file existed.

#### Scenario: Everything in the environment

- **GIVEN** the environment sets `ATLASSIAN_BASE_URL`, `ATLASSIAN_EMAIL` and `ATLASSIAN_API_TOKEN`
- **AND** the credentials file sets the same variables to other values
- **WHEN** a Jira command runs
- **THEN** it uses the environment values only

#### Scenario: Everything in the file

- **GIVEN** the credentials file sets `ATLASSIAN_BASE_URL`, `ATLASSIAN_EMAIL` and `ATLASSIAN_API_TOKEN`
- **AND** the environment sets none of them
- **WHEN** a Jira command runs
- **THEN** it uses the file values

#### Scenario: The environment overrides one variable

- **GIVEN** the credentials file sets `ATLASSIAN_BASE_URL`, `ATLASSIAN_EMAIL` and `ATLASSIAN_API_TOKEN`
- **AND** the environment sets `ATLASSIAN_EMAIL=other@example.com`
- **WHEN** a Jira command runs
- **THEN** it authenticates as `other@example.com` with the token from the file, at the base URL from the file

#### Scenario: The file fills in what the environment lacks

- **GIVEN** the environment sets `ATLASSIAN_BASE_URL` and `ATLASSIAN_API_TOKEN`
- **AND** the credentials file sets `ATLASSIAN_EMAIL`
- **WHEN** a Jira command runs
- **THEN** it authenticates with the email from the file

#### Scenario: Bitbucket token in the environment, email in the file

- **GIVEN** the environment sets `BITBUCKET_API_TOKEN` but neither `BITBUCKET_USERNAME` nor `ATLASSIAN_EMAIL`
- **AND** the credentials file sets `ATLASSIAN_EMAIL`
- **WHEN** a Bitbucket command runs
- **THEN** it authenticates with the file's `ATLASSIAN_EMAIL` as the user name

#### Scenario: Preferred name in the file, fallback name in the environment

- **GIVEN** the credentials file sets `BITBUCKET_USERNAME` and `BITBUCKET_API_TOKEN`
- **AND** the environment sets `ATLASSIAN_EMAIL`
- **WHEN** a Bitbucket command runs
- **THEN** it authenticates with the file's `BITBUCKET_USERNAME`

#### Scenario: Sonar host

- **GIVEN** the environment sets `SONAR_TOKEN` but not `SONAR_BASE_URL`
- **AND** neither does the credentials file
- **AND** `sonar-project.properties` sets `sonar.host.url`
- **WHEN** an `af sonar` command runs
- **THEN** it uses the token from the environment and the host from `sonar-project.properties`

#### Scenario: Value set nowhere

- **GIVEN** neither the environment nor the credentials file sets `ATLASSIAN_BASE_URL`
- **WHEN** a Jira command runs
- **THEN** it fails with an error that says `ATLASSIAN_BASE_URL` is not set
- **AND** names the environment, `./.env` and the credentials file path as places to set it

### Requirement: A token from the file only goes to a base URL from the file

For a service whose base URL is configurable (Atlassian, Jenkins, SonarQube), the CLI SHALL refuse credentials whose token comes from the credentials file and whose base URL comes from the environment (including `./.env`), whichever variable names supply them, and SHALL send nothing. The error SHALL name both variables and say that they must be set in the same place. A token from the environment with a base URL from the file SHALL be accepted. For SonarQube, a token from the file SHALL require `SONAR_BASE_URL` from the file, and `sonar.host.url` from `sonar-project.properties` SHALL be used only with a token from the environment. Bitbucket Cloud, whose host is fixed, SHALL NOT be restricted.

#### Scenario: Base URL from the environment, token from the file

- **GIVEN** the credentials file sets `ATLASSIAN_BASE_URL`, `ATLASSIAN_EMAIL` and `ATLASSIAN_API_TOKEN`
- **AND** the environment sets `ATLASSIAN_BASE_URL=https://other.example`
- **WHEN** a Jira command runs
- **THEN** it fails with an error saying `ATLASSIAN_BASE_URL` comes from the environment but `ATLASSIAN_API_TOKEN` from the credentials file
- **AND** no request is sent

#### Scenario: A project on another site

- **GIVEN** the credentials file sets `ATLASSIAN_BASE_URL`, `ATLASSIAN_EMAIL` and `ATLASSIAN_API_TOKEN`
- **AND** the project's `./.env` sets `ATLASSIAN_BASE_URL` and `ATLASSIAN_API_TOKEN` for another site
- **WHEN** a Jira command runs
- **THEN** it uses the base URL and token from `./.env` and the email from the file

#### Scenario: Token from the file, base URL set nowhere

- **GIVEN** the credentials file sets `ATLASSIAN_API_TOKEN` and `ATLASSIAN_EMAIL` but not `ATLASSIAN_BASE_URL`
- **AND** the environment does not set it either
- **WHEN** a Jira command runs
- **THEN** it fails with an error saying `ATLASSIAN_BASE_URL` is not set and must be set in the credentials file

#### Scenario: Sonar token from the file and sonar.host.url

- **GIVEN** the credentials file sets `SONAR_TOKEN` but not `SONAR_BASE_URL`
- **AND** `sonar-project.properties` sets `sonar.host.url`
- **WHEN** an `af sonar` command runs
- **THEN** it fails with an error saying `SONAR_BASE_URL` is not set and `sonar.host.url` is not used with a token from the file

#### Scenario: Status names a refused pairing

- **GIVEN** the credentials file sets `ATLASSIAN_API_TOKEN`
- **AND** the environment sets `ATLASSIAN_BASE_URL`
- **WHEN** the user runs `af auth status`
- **THEN** the Atlassian section names the refused pairing without printing either value
- **AND** the exit code is 1

### Requirement: The credentials file is never sent to a service

A command that reads a file the user names and sends its contents to a service SHALL refuse the credentials file, whether it is named by its path, through a symbolic link or through a hard link. The refusal SHALL cover the file in use and the files at the default locations (`$XDG_CONFIG_HOME/artifex/credentials.env` and `~/.config/artifex/credentials.env`), whatever `AF_CREDENTIALS_FILE` is set to. The home directory SHALL be taken from the user database as well as from `HOME`, so that changing `HOME` does not lift the refusal. This covers the `-file` flags of the prose commands, `af jira attach`, `af confluence attach` and `af bb downloads upload`. The refusal SHALL happen before anything is sent.

#### Scenario: Body file names the credentials file

- **WHEN** the user runs `af jira comment MR-4 --body-file ~/.config/artifex/credentials.env`
- **THEN** the command fails with an error saying the path is the af credentials file
- **AND** no request is sent

#### Scenario: Symbolic link to the credentials file

- **GIVEN** `notes.md` is a symbolic link to the credentials file
- **WHEN** the user runs `af confluence attach 123 notes.md`
- **THEN** the command fails with the same error

#### Scenario: AF_CREDENTIALS_FILE points elsewhere

- **GIVEN** `AF_CREDENTIALS_FILE` is set to another file
- **WHEN** the user runs `af jira comment MR-4 --body-file ~/.config/artifex/credentials.env`
- **THEN** the command still fails with the error saying the path is the af credentials file

#### Scenario: Upload of several files

- **GIVEN** one of the paths given to `af bb downloads upload` is the credentials file
- **WHEN** the command runs
- **THEN** it fails before any file is uploaded

### Requirement: Credential status command

The CLI SHALL provide `af auth status [--json]`, which shows the credentials file path and whether it was found, and for each variable of each service whether it comes from the environment, from the credentials file or is not set, naming the fallback variable a value came from. It SHALL name, per service, a pairing that the service's commands would refuse (see the requirement on base URLs). It SHALL NOT print any credential value. It SHALL exit 1 when the credentials file is unsafe, `AF_CREDENTIALS_FILE` names a file that cannot be read, or a pairing would be refused, and 0 otherwise, including when the default file is missing or cannot be opened.

#### Scenario: Status never prints values

- **GIVEN** credentials are set in the file and in the environment
- **WHEN** the user runs `af auth status`
- **THEN** the output says `environment`, `credentials file` or `not set` for each variable
- **AND** contains no token, user name or base URL

#### Scenario: Variable set in both places

- **GIVEN** `ATLASSIAN_EMAIL` is set in the environment and in the credentials file
- **WHEN** the user runs `af auth status`
- **THEN** `ATLASSIAN_EMAIL` is shown as coming from the environment

#### Scenario: Unsafe file

- **GIVEN** the credentials file has mode `640`
- **WHEN** the user runs `af auth status`
- **THEN** the error names `chmod 600`
- **AND** the exit code is 1

#### Scenario: Default file that cannot be opened

- **GIVEN** the default credentials file exists but the process may not open it
- **WHEN** the user runs `af auth status`
- **THEN** the output says the file cannot be read and that the environment is used
- **AND** the exit code is 0
