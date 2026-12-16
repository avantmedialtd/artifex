## ADDED Requirements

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
