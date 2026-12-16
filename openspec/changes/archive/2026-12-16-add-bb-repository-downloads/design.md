# Design: Bitbucket repository downloads

## Decisions

- **D1. A `downloads` noun with four actions**, like `pr`, `pipeline` and `branch`. `download` is an alias, because both spellings are natural and the Jira and Confluence commands use the singular.
- **D2. `get` reuses `atlassian/lib/download.ts`.** It already gives a fresh temp folder, `--out`, `--force`, size-checked exclusive writes, and redirects that send credentials only to the API origin. A download has no ID, so its name stands in for one.
- **D3. The content URL is built from the name**, percent-encoded as one path segment, and never taken from the listing's `links`.
- **D4. `get` lists first.** The listing gives the sizes the helper checks against, and lets a wrong name fail with the list of names before anything is written.
- **D5. `upload` sends one request per file.** A failure then names its file, and the files already sent stay. The file is attached as a disk-backed blob, so a large report is not read into memory.
- **D6. `upload` replaces silently**, as the API does. Bitbucket has no create-only mode, and checking first would race. The help text and docs say so.
- **D7. The 402 hint lives in the command.** Bitbucket's body is plain text, which the shared error parser reduces to the status line.

## Verified on 2026-12-16 (API token)

- `list` and `get` against the public `atlassian/aui`: paging, a temp folder, `--name`, and `--out -` streaming the listed byte count.
- A Free-plan workspace answers 402 to list, get and upload.

## Not verified

- A successful `upload` and `delete`. They follow the API spec (multipart `files` field, 201; DELETE, 204).
