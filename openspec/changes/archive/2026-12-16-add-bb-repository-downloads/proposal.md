# Upload and download Bitbucket repository files from af

## Why

Agents cannot fetch a pipeline step's artifacts, such as a Playwright report with its traces: Bitbucket Cloud has no public API for them, and the internal endpoint refuses API tokens (see the archived `add-bb-pipeline-schedules`). Atlassian's recommended route is the repository's Downloads: the step uploads the file there, and anything with a token can fetch it. af has no command for Downloads, so both halves still need `curl` or the browser.

## What Changes

- `af bb downloads list` lists the repository's downloads: name, size, download count, upload date and uploader.
- `af bb downloads get [<name>...] [--name PATTERN] [--out <dir|->] [--force]` downloads them.
    - Without a name it fetches every download. Names select exactly, and `--name` narrows by pattern.
    - The destination, `--out`, `--force` and `--json` behave as for `af jira download`, through the same helper: a fresh folder in the OS temp directory by default.
- `af bb downloads upload <file>... [--as NAME]` uploads files. A file is stored under its base name, or under `--as` when one file is given, and replaces a download of the same name.
- `af bb downloads delete <name>...` deletes downloads.
- `download` is accepted as an alias of `downloads`.
- Bitbucket answers every Downloads call from a Free-plan workspace with HTTP 402. af reports that as a plan limit instead of "Payment Required".

## Impact

- Affected spec: `bitbucket-command` (new requirements).
- Code: `bitbucket/lib/downloads.ts` (new), `bitbucket/lib/client.ts`, `bitbucket/lib/request.ts` (`bbUpload`), `bitbucket/lib/formatters.ts`, `bitbucket/lib/types.ts`, `commands/bitbucket.ts`.
- Docs: `README.md`, `CLAUDE.md`, the `af bitbucket` help text.
- Token scopes: repository read for `list` and `get`, repository write for `upload` and `delete`.
- Not verified against the real API: `upload` and `delete`, because the only workspace available for testing is on the Free plan.
