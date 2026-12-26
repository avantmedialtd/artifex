# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Artifex** is a development utility tool written in TypeScript. The project uses:

- **TypeScript** for type-safe code
- **Bun** for CLI runtime (native TypeScript/JSX execution)
- **Prettier** for automated code formatting
- **OXLint** for fast JavaScript/TypeScript linting
- **CSpell** for automated spell checking
- **Vitest** for testing

## Project Structure

The project follows a modular command-based architecture:

```
main.ts              - Entry point (~8 lines, delegates to router)
router.ts            - Command routing logic
commands/            - Command handler modules
├── npm.ts           - npm upgrade command
├── bun.ts           - bun upgrade command
├── spec.ts          - spec archive/propose commands
├── versions.ts      - versions push/reset commands
├── jira.ts          - Jira issue management
├── confluence.ts    - Confluence page management
├── auth.ts          - af auth status (credential sources, never values)
└── help.ts          - help command
atlassian/lib/       - Shared Atlassian infrastructure
├── config.ts        - Shared config (ATLASSIAN_* / JIRA_*, via utils/credentials.ts)
├── adf.ts           - ADF converter facade: textToAdf / adfToText / textToAdfKeepingMedia (shared by Jira + Confluence)
├── markdown-to-adf.ts - Markdown → ADF: marked's GFM lexer plus af's own mapper
├── adf-to-markdown.ts - ADF → markdown renderer
├── adf-media.ts     - media: references and reconcileMedia (keeps embedded images through an update)
├── adf-types.ts     - ADF type definitions
├── download.ts      - Attachment downloads shared by Jira + Confluence (safe names, temp-file writes)
└── request.ts       - Shared HTTP request helper with auth
jira/lib/            - Jira API client and formatters
confluence/lib/      - Confluence API client and formatters
utils/               - Utility modules
├── output.ts        - Terminal output formatting with ANSI colors
├── credentials.ts   - Per-service credentials: the environment first, then the chmod 600 credentials file
├── env.ts           - .env parsing (parseEnvContent) and loadEnv for ./.env
├── claude.ts        - Claude Code CLI availability check
├── text-input.ts    - Prose input from an inline flag, a -file twin, or stdin (readProse)
├── cli-args.ts      - --name=value splitting and strict option checks (checkStrictArgs)
├── concurrency.ts   - mapWithConcurrency: at most N calls in flight, results in input order
└── format-bytes.ts  - formatBytes: B / KB / MB with one decimal
```

### Key Files

- `main.ts` - Minimal entry point that delegates to the router
- `router.ts` - Parses command-line arguments and routes to appropriate command handler
- `commands/*.ts` - Each command in its own module for maintainability and testability
- `utils/output.ts` - Consistent output formatting using ANSI color codes (no external dependencies)

## Development Commands

### Code Formatting

The project uses Prettier with custom configuration for automated code formatting:

- `bun run format` - Format all files in the project
- `bun run format:check` - Check if files are formatted correctly (fails on violations)
- `bun run format:write` - Explicitly format all files (same as `format`)

**Prettier Configuration:**

- 4-space indentation (`tabWidth: 4`)
- 100-character line width (`printWidth: 100`)
- Single quotes for strings (`singleQuote: true`)
- Trailing commas in all locations (`trailingComma: 'all'`)
- Arrow function parens only when needed (`arrowParens: 'avoid'`)
- LF line endings (`endOfLine: 'lf'`)

**Enforcement:** Formatting is enforced in CI (Jenkinsfile) and pre-push git hooks. All code must pass `bun run format:check` before being pushed.

### Linting

- `bun run lint` - Check code for linting errors
- `bun run lint:fix` - Auto-fix linting errors
- `bun run lint:check` - Check code for linting errors (same as `lint`)

### Spell Checking

The project uses CSpell for automated spell checking:

- `bun run spell:check` - Check spelling in all files

**CSpell Configuration:**

- Configuration is in `.cspell.json`
- Checks TypeScript, JavaScript, Markdown, and JSON files
- Custom dictionary for project-specific terms and proper names
- Ignores `node_modules`, `.git`, and build outputs

**Enforcement:** Spell checking is enforced in CI (Jenkinsfile). All code must pass `bun run spell:check` before being merged.

### Testing

- `bun test` - Run all tests
- `bun run test:watch` - Run tests in watch mode
- `bun run test:coverage` - Run tests with coverage report

## Architecture

### Command-Based Architecture

The CLI follows a modular command-based architecture where each command is implemented in its own module. This provides:

- **Separation of concerns** - Each command module is self-contained
- **Easy testing** - Command handlers can be tested in isolation
- **Maintainability** - Adding new commands doesn't require modifying existing code
- **Consistent error handling** - All commands use shared output utilities

### Command Handler Pattern

All command handlers follow this pattern:

```typescript
export async function handleCommandName(args...): Promise<number> {
    // 1. Validate inputs
    // 2. Perform command logic
    // 3. Return exit code (0 = success, 1 = error)
}
```

### Output Utilities

The `utils/output.ts` module provides consistent terminal output:

- **Color functions**: `success()`, `error()`, `info()`, `warn()`
- **Formatting functions**: `header()`, `section()`, `listItem()`
- **Uses chalk** - Color library from Ink's dependencies
- **`link(text, url)`** - OSC 8 terminal hyperlink; control characters in the URL are percent-encoded, so a URL from a server cannot end the sequence early
- **Graceful degradation** - Works in terminals without color support

### Ink UI Framework Integration

The project uses **Ink** (https://github.com/vadimdemedes/ink) for building interactive command-line interfaces with React components. Ink enables rich UI features including live progress indicators, interactive forms, real-time dashboards, and complex layouts using React's component model and Flexbox.

#### Component Library

All Ink components are located in the `components/` directory:

```
components/
├── messages.tsx       # Success, Error, Info, Warn components
├── layout.tsx         # Header, Section, ListItem components
├── progress.tsx       # Spinner, ProgressBar components
├── input.tsx          # TextInput component
├── select.tsx         # Select/Choice component with keyboard navigation
├── confirm.tsx        # Confirmation (yes/no) component
├── table.tsx          # Data table with Flexbox layout
└── status-display.tsx # Multi-line live status display
```

#### Rendering Patterns

**Pattern 1: Static Output (Simple Messages)**

For simple, one-off messages, use the backward-compatible wrapper functions in `utils/output.ts`:

```typescript
import { success, error, info, warn, header, section, listItem } from '../utils/output.ts';

success('Operation completed!');
error('Something went wrong');
header('Processing Files');
listItem('file1.txt');
```

These functions use chalk for coloring and are optimized for static content.

**Pattern 2: Interactive Components (Full Control)**

For interactive or live-updating UI, render Ink components directly:

```typescript
import { render } from '../utils/ink-render.tsx';
import { Spinner } from '../components/progress.tsx';

function MyComponent() {
    return <Spinner label="Loading..." />;
}

const { waitUntilExit } = render(<MyComponent />);
await waitUntilExit();
```

#### Available Components

**Message Components** (`components/messages.tsx`)

- `<Success message="..." />` - Green success message
- `<Error message="..." />` - Red error message
- `<Info message="..." />` - Cyan info message
- `<Warn message="..." />` - Yellow warning message

**Layout Components** (`components/layout.tsx`)

- `<Header>text</Header>` - Blue header with spacing
- `<Section>text</Section>` - Cyan section header with spacing
- `<ListItem symbol="•">text</ListItem>` - Indented list item with symbol

**Progress Components** (`components/progress.tsx`)

- `<Spinner label="..." />` - Animated spinner with optional label
- `<ProgressBar value={50} label="..." width={40} />` - Progress bar with percentage

**Input Components** (`components/input.tsx`)

- `<TextInput placeholder="..." onChange={...} onSubmit={...} />` - Text input with keyboard handling

**Selection Components** (`components/select.tsx`)

- `<Select options={[...]} onSelect={...} />` - Single-select menu with keyboard navigation
- `<Select options={[...]} multiSelect onSubmit={...} />` - Multi-select menu

**Confirmation Component** (`components/confirm.tsx`)

- `<Confirm message="..." onConfirm={...} />` - Yes/no prompt

**Table Component** (`components/table.tsx`)

- `<Table data={[...]} columns={[...]} />` - Flexible table with auto-width columns

**Status Display** (`components/status-display.tsx`)

- `<StatusDisplay statuses={[...]} />` - Multi-line status tracker for parallel operations

#### Signal Handling

The `render()` utility in `utils/ink-render.tsx` automatically handles SIGINT (Ctrl+C) and SIGTERM signals for graceful shutdown. Components will unmount cleanly when the user interrupts execution.

#### TypeScript and JSX

- **File extensions**: Use `.tsx` for files with JSX, `.ts` for files without JSX
- **Runtime**: The CLI executables use Bun (`#!/usr/bin/env bun`) for native TypeScript and JSX execution without transpilation
- **Configuration**: `tsconfig.json` is configured with `"jsx": "react-jsx"` and `"allowImportingTsExtensions": true`
- **Imports**: Use `.ts` or `.tsx` extensions in import statements (ES module convention)

#### Demo Command

Run `af demo` to see all Ink components in action with live updates, animations, and interactive features. This serves as a reference implementation showing:

- Static message and layout components
- Animated spinners and progress bars
- Live-updating status displays
- Component lifecycle and state management

Example output:

```
Ink Component Demo

Message Components
  ✓ Operation completed successfully!
  ✗ An error occurred
  ℹ This is an informational message
  ⚠ Warning message

Progress Indicators
  ⠋ Loading...
  Building project ████████░░░░░░░░░░ 45%

Status Tracking
  ✓ Installing dependencies...
  ⟳ Running tests...
  ○ Building project...
```

#### Best Practices

1. **Use static output for simple messages** - The wrapper functions are optimized for fire-and-forget output
2. **Use Ink components for interactive UI** - Leverage React hooks and state management for dynamic interfaces
3. **Handle cleanup properly** - Use `useEffect` cleanup functions for timers and subscriptions
4. **Test in real terminals** - Interactive components should be tested in actual terminal emulators
5. **Add detailed comments** - Explain Ink-specific patterns for future contributors

### Stop Hook Command

The `af stop-hook` command conditionally runs E2E tests based on whether relevant source files have changed. It's designed to be used as a Claude Code Stop hook to avoid running slow E2E tests when only non-code files (like OpenSpec proposals) were modified.

#### Usage

```bash
af stop-hook  # Check for changes and run e2e if needed
```

#### Behavior

1. Detects changed files using git (staged, unstaged, and untracked)
2. Filters out ignored paths (default: `openspec/`)
3. If relevant files changed: runs `af e2e`
4. If only ignored paths changed: exits 0 (skips e2e)

#### Exit Codes

- `0` - Success (e2e passed or skipped)
- `2` - E2E tests failed

#### Configuration

Create an optional `af.json` in the project root to customize behavior:

```json
{
    "stopHook": {
        "ignoredPaths": ["openspec/", "docs/", "scripts/"],
        "command": "npm run test:e2e"
    }
}
```

All settings are optional. If `ignoredPaths` is specified, it completely replaces the defaults.

#### Claude Code Hook Setup

Add to your `.claude/settings.json`:

```json
{
    "hooks": {
        "Stop": [
            {
                "matcher": "",
                "hooks": [
                    {
                        "type": "command",
                        "command": "af stop-hook",
                        "timeout": 3600
                    }
                ]
            }
        ]
    }
}
```

### Credentials

Every service command gets its credentials from `resolveCredentials(service)` in `utils/credentials.ts`; nothing else reads a credential variable from `process.env`.

- **The environment wins, variable by variable.** `SERVICES` lists each service's keys, every key with its variable names (preferred first, then legacy fallbacks). For each name in that order, `resolveCredentials` takes the environment's value, or else the file's, so a key's preferred name is tried in both places before a fallback name is (a file's `BITBUCKET_USERNAME` beats an `ATLASSIAN_EMAIL` in the environment). An empty value counts as unset. The result carries `values`, `from` (the variable name) and `sources` (`env` or `file`) per key. The file therefore behaves like a `.env` shared by every directory, and an environment-only setup works exactly as before.
    - **A token from the file only goes to a base URL from the file.** A service's `binding` in `SERVICES` names its token key and the key of the base URL it is sent to (Atlassian, Jenkins, Sonar; Bitbucket Cloud's host is fixed in the code and has none). When the token comes from the file and the base URL from the environment, `resolveCredentials` throws `CredentialsBindingError` (the message from `hostBindingProblem`), so nothing is sent: otherwise the environment, or a `.env` in an untrusted checkout, could point af at its own host and receive the token from the file. A project on another site sets both values. With a token from the file and no base URL, `missingCredentialHint(resolved, key)` says to set the URL in the file. `af auth status` resolves with `checkHostBinding: false` and reports the problem instead.
    - Sonar's base URL is `SONAR_BASE_URL` (environment, then file), then `sonar.host.url` from `sonar-project.properties`, but `sonar.host.url` is used only with a token from the environment (`tokenFromFile`): the properties file sits in the checkout.
    - Proxy variables that Bun's `fetch` honors (`HTTPS_PROXY`, …) still come from the environment.
- **The credentials file.** `$AF_CREDENTIALS_FILE`, else `$XDG_CONFIG_HOME/artifex/credentials.env` (only when absolute), else `~/.config/artifex/credentials.env`. Same `KEY=value` names as the environment, parsed by `parseEnvContent` in `utils/env.ts`. Its values stay in the module and are never copied into `process.env`, so `env`, child processes (the `af stop-hook` command) and anything an agent runs in the shell never see them.
- **When there is no usable file.** A missing default file is not an error. Neither is a default file the process may not open (`EACCES` / `EPERM`: a CI container with another user's home directory, or an agent sandbox that hides the file): only the environment is used, `credentialsFileUnreadable()` returns the open error, and `missingCredentialHint()` adds it to a "not set" error. With `AF_CREDENTIALS_FILE`, a missing or unreadable file is an error.
- **Refused like ssh.** On POSIX, a file that the group or others can read or write (`mode & 0o077`), that the current user does not own, or that is not a regular file throws `CredentialsFileError` naming the `chmod 600` fix, even when the environment sets every value. The checks run on the opened descriptor, so a symlink is judged by its target. Windows has no such bits, so there af relies on the user profile's access control lists and `af auth status` shows no mode.
- **Never sent to a service.** `isCredentialsFile(path)` recognizes the file by path, by device and inode (a hard link) and by real path (a symlink). It checks the path in use and the default locations (`credentialsFileLocations()`, with the home directory also read from the user database), because whoever starts af can point `AF_CREDENTIALS_FILE`, `XDG_CONFIG_HOME` or `HOME` elsewhere. Every command that reads a file the user names and sends its contents out refuses it: `readProse` (the `-file` flags), `addAttachment` in the Jira and Confluence clients, and `planUploads` for `af bb downloads upload`. A new command of that kind must call `assertNotCredentialsFile(path)` before it reads.
- `peekCredential(service, key)` never throws and is for display only (the base URL in the formatters' links).
- **Tests.** `test/setup.ts` (vitest `setupFiles`) points `XDG_CONFIG_HOME` at a directory that does not exist, so no test reads a developer's real file; tests of the file set `AF_CREDENTIALS_FILE` and call `resetCredentialsCache()`. A test that starts af with its own `env` must pass `XDG_CONFIG_HOME` through (see `isolatedConfigHome` in `integration.test.ts`), or the child reads the real file, which fills in every variable the test left unset.
- **`af auth status [--json]`** (`commands/auth.ts`) shows the file in use and, per service, where each variable comes from (`environment`, `credentials file` or `not set`, and the fallback name when one was used). `--json` gives `file.status` (`found`, `missing`, `unreadable` or `error`) and per variable `{ set, source?, from? }`, plus a service's `problem` when its pairing would be refused. It never prints a value. It exits 1 when the file is unsafe, `AF_CREDENTIALS_FILE` cannot be read or a pairing would be refused, and 0 when a default file is merely missing or unreadable.

### Atlassian Configuration

The Jira, Confluence, and Bitbucket commands share authentication via environment variables or the credentials file (see Credentials). The preferred variable names are `ATLASSIAN_*`, with `JIRA_*` supported as legacy fallback:

```
ATLASSIAN_BASE_URL=https://your-domain.atlassian.net
ATLASSIAN_EMAIL=your-email@example.com
ATLASSIAN_API_TOKEN=your-api-token
```

Legacy variables (`JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`) are also supported. When both are set, `ATLASSIAN_*` takes precedence.

The shared infrastructure lives in `atlassian/lib/`:

- `config.ts` - Reads the `atlassian` credentials (env, then file) with fallback logic
- `adf.ts` - Markdown ↔ ADF converters used by both Jira and Confluence. A facade over three modules:
    - `markdown-to-adf.ts` lexes GitHub-flavored markdown with `marked` (one module-level `Marked` instance, `.lexer()` only, never `setOptions`/`use`) and maps the tokens to ADF with af's own rules: a single newline is a hard break, raw HTML stays literal text, the `code` mark is combined only with links, nested quotes are flattened, and task items become ☐ / ☑ bullets rather than ADF task items. Input nested more than 100 levels deep, or deep enough to overflow the stack, is kept as written.
    - `---` directly under a line of text is a setext heading underline (as on GitHub), so a separator needs a blank line before it.
    - `adf-to-markdown.ts` renders ADF back to canonical markdown, including tables, nested lists, task items, mentions, emoji and inline cards; it never throws. For the regression corpus and typical agent text, `textToAdf → adfToText → textToAdf` reproduces the same ADF; text typed in the Jira UI can hit documented limits (delimiter characters in running text, emphasis forms marked cannot express).
    - **Media.** Embedded images and files are no longer skipped (this supersedes decision D11 of the archived `replace-markdown-adf-converter`).
        - `adfToText` writes them as `media:` references: a `mediaSingle` as `![name](media:<uuid>)` on its own line, with its caption as the title; a `mediaGroup` as one `[name](media:<uuid>)` line per file; a `mediaInline` as `[name](media:<uuid>)` in its sentence; and an external image as `![alt](url)`, which reads back as a link.
        - The name is `alt`, or else the name an optional `adfToText(adf, { mediaNames })` map gives for the UUID (Confluence passes attachment `fileId` → title). It is escaped so that it reads back unchanged.
        - Only a UUID makes a usable `id`. Text that merely looks like a reference gets backslashes and stays text.
        - `textToAdf` reads a valid reference (`media:` plus a UUID, in any case) back with default presentation (`mediaSingle { layout: "center" }`, `collection: ""`). A paragraph of exactly one image becomes a `mediaSingle`, a paragraph of only file links becomes a `mediaGroup`, and a reference among other text becomes a `mediaInline`. A `media:` URL that is not valid, or one in a heading, stays text.
        - ADF allows no `mediaGroup` in a list item, so file links there stay inline. A table cell is promoted only when it holds exactly one image.
    - `adf-media.ts` holds the reference helpers and `reconcileMedia(next, current, mediaNames?)`. That function matches media by UUID against the stored document and copies back the stored attributes and marks (layout, width, collection, pixel size, …).
        - An alt equal to the name the stored node shows stays as stored, absent included. An unchanged caption keeps its formatting.
        - It returns `{ doc, removed, unknown }`. `textToAdfKeepingMedia(markdown, current, mediaNames?)` is `reconcileMedia(textToAdf(markdown), …)`, and every update path uses it.
        - A spike on 2026-11-12 confirmed that both products accept the defaults and keep the attachment when an embed is removed. Jira accepts only media from the issue's own attachments; Confluence renders a node copied from another page.
    - Tests validate every output against the vendored ADF JSON schema (`test/fixtures/adf-schema-full.json`) and the regression corpus of agent-style markdown (`test/fixtures/adf-corpus.json`), using the helpers in `test/helpers/adf.ts`.
- `request.ts` - Authenticated HTTP request helpers:
    - `request<T>(url)` for JSON endpoints
    - `requestText(url)` for plain-text endpoints (Bitbucket pipeline logs, PR diffs)
    - `paginate<T>(url)` async-iterable for cursor-paginated endpoints (Bitbucket Cloud)
    - a non-2xx response throws `AtlassianHttpError` (the parsed message plus the HTTP `status`); a Bitbucket error's per-field details (`error.fields`) are appended to its message as `field: detail` lines
    - `errorMessageFrom(response)` is that parser, exported for callers that fetch by hand (the attachment download)
- `download.ts` - Downloads attachments to local files for `af jira download` and `af confluence download` (see Jira Attachments)

### Jira Custom Fields

The `af jira` command supports custom fields end-to-end:

- `af jira fields` — list instance-wide custom fields
- `af jira fields --project PROJ --type Story` — show required + allowed values for create
- `af jira create ... --field storyPoints=5 --field severity=High`
- `af jira update PROJ-1 --field storyPoints=8` (empty value clears)
- `af jira get PROJ-1` — renders a "Custom Fields" section when values are present
- `af jira list PROJ --show-field storyPoints,severity` — extra columns on demand

References resolve in order: alias configured in `af.json` → display name (case-insensitive, errors on ambiguity) → raw `customfield_<digits>` id.

Optional aliases go in `af.json`:

```json
{
    "jira": {
        "customFields": {
            "storyPoints": { "id": "customfield_10016" },
            "sprint": { "id": "customfield_10020", "type": "sprint" }
        }
    }
}
```

Field metadata is cached under `~/.cache/artifex/jira/<instance-slug>/`. Use `--refresh` on `af jira fields` to bust the cache.

### Jira Workflow, Move, and Agile Operations

Beyond CRUD, `af jira` covers transitions-with-screens, issue moves, worklogs, bulk operations, and the Jira Software (Agile) surface:

- **Transitions carry screens.** `af jira transition KEY --to Done --resolution Fixed --comment "…" --field name=value` sends `fields` + `update` to `POST /issue/{key}/transitions`; the comment is ADF in `update.comment`; a 409 (concurrent transition) retries with backoff. `af jira transitions KEY` requests `?expand=transitions.fields` and shows which transitions present a screen and what they require. (A field goes in either `fields` or `update`, never both.)
- **Reparent.** `af jira update KEY --parent PARENT` sets the canonical `parent` field (it replaced Epic Link); `--clear-parent` attempts `parent: null` (provisional — Jira's clearing behavior is undocumented and varies by project type).
- **Embedded images.** `af jira get` and the comment listing show embedded media as `media:` references (see `adf-media.ts` above). `update --description…` and `comment edit` read the current document first (`GET /issue/{key}?fields=description`, `GET /issue/{key}/comment/{id}`), build the new one with `textToAdfKeepingMedia`, and then PUT it. So a kept `![…](media:…)` line keeps its image exactly. When the new text drops media, a warning on stderr names them and says the attachment is still on the issue; the exit code stays 0, and `--json` output is unchanged. `--description ""` still clears the description, and warns too. Creating an issue, adding a comment, and transition and worklog comments send default attributes with no extra request. Jira rejects a write whose media are not attachments of that issue (400 `ATTACHMENT_VALIDATION_ERROR`), so a reference copied from another issue fails, and `create` cannot embed an existing file.
- **Comments.** `af jira comment KEY --body …` adds a comment (`--add` is an alias of `--body`; with no body flag the comments are listed), and `--body-file <path>` or `--body-file -` (stdin) takes the body from a file. `comment edit KEY <id>` takes the same flags; `comment delete KEY <id>`. `--visibility "Role"` (or `group:Name`) restricts the platform comment. `--internal` / `--public` route through the JSM Service Desk API (`/rest/servicedeskapi/...`), since the platform `jsdPublic` flag is read-only; that text is sent as typed and JSM renders it as wiki markup, not markdown.
- **Multi-line text.** Every prose flag has a `-file` twin taking a path or `-` for stdin: `--body-file`, `--description-file` (issue and version descriptions) and `--comment-file` (transition and worklog comments). Inside quotes the shell passes `\n` through as a backslash and an `n`, and double quotes also run backticks and expand `$`, so send multi-line markdown with a quoted heredoc, flush-left: `af jira comment KEY --body-file - <<'AF_BODY'` … `AF_BODY`. Stdin is read only on an explicit `-`. The resolver is `readProse` in `utils/text-input.ts`; it never unescapes `\n`.
- **Strict parsing.** The prose subcommands (`comment`, `create`, `update`, `transition`, `worklog`, `version-create`, `version-update`), the attachment subcommands (`attachments`, `download`) and the `request` actions reject unknown options and extra positionals with a suggestion (`checkStrictArgs` in `utils/cli-args.ts`); other subcommands stay lenient. Every subcommand accepts `--name=value`.
- **Service desk requests.** `af jira create` in a Jira Service Management project makes a platform issue with no Customer Request Type. `af jira request create --service-desk <id|project-key> --request-type <id|name> --summary … [--description… | --description-file …] [--field name=value] [--field-json '{…}']` posts to `/rest/servicedeskapi/request` instead, so the request gets its type.
    - `af jira request types <service-desk>` lists the request types (every page), and `af jira request fields <service-desk> <request-type>` lists a type's fields with their valid values.
    - A service desk given by project key costs one `GET /servicedesk/{key}`; a request type given by name is matched, case ignored, against the list. Bare digits are IDs and cost nothing.
    - `create` always reads the request type's fields. A `--field` name resolves against them only: field ID → `af.json` alias → the name in the request type (the portal label) → the Jira field name through the field registry. A value of a field with `validValues` is matched by label or value and sent as `{ id }`; one that matches nothing fails before the POST.
    - The description, and a multi-line text field, are markdown converted to ADF, and the body carries `isAdfRequest: true` (experimental at Atlassian). A run against a Free-plan service desk on 2026-12-04 confirmed that Jira accepts the flag and renders the markdown.
    - af does not check required fields itself, because a request type can fill one from a hidden preset. When the POST answers 400, the error also names the required fields that were not given.
    - The calls and the encoding live in `jira/lib/service-desk.ts`, over `requestServiceDesk` in the client. The Service Desk API reports errors as `{ errorMessage }` or `{ errors: [{ errorMessage }] }`, and `jiraFetch` reads both. Raising on behalf of a customer, participants and attachments on create are not supported.
- **editmeta.** `af jira editmeta KEY` reports editable fields + allowed values (the edit-context twin of `fields`/createmeta).
- **Move + bulk (async).** `af jira move KEY --to-project P [--type T]` and `af jira bulk <delete|transition|edit> --jql "…"` use the asynchronous bulk endpoints (`POST /bulk/issues/*` → poll `GET /bulk/queue/{taskId}`). Selections chunk to ≤1000 issues and run serially (within the global 5-concurrent ceiling). Bulk transition refuses screen/field-requiring transitions and points at single-issue `transition`. Move infers status/field defaults so cross-workflow moves don't need a hand-built mapping.
- **Worklogs.** `af jira worklog add/list/update/delete`; comments render as ADF; `started` defaults to now in Jira's timestamp format.
- **Agile (Jira Software).** The client speaks a second base path, `/rest/agile/1.0`, for `af jira rank KEY --above/--below KEY2`, `af jira sprint add/remove`, `af jira boards`, and `af jira sprints --board <id>`. Sprint ownership is intentionally not duplicated from the `pm` skill.
- **Watch/vote.** `af jira watch/unwatch KEY` (unwatch resolves the caller via `/myself` for the accountId-scoped delete) and `af jira vote KEY`.

All subcommands support `--json`. The client lives in `jira/lib/client.ts` (`request` = `/rest/api/3`, `requestAgile` = `/rest/agile/1.0`, `requestServiceDesk` = `/rest/servicedeskapi`, all via a shared `jiraFetch`; `JiraApiError` carries the HTTP status).

- **HTTP errors and retries.** A `JiraApiError` message from `jiraFetch` starts with `HTTP <status>` (then `: ` and Jira's message, when there is one). An `X-Seraph-LoginReason` header other than `OK` adds a line saying Jira did not accept the credentials and the request ran anonymously (such a request is not retried). `jiraFetch` retries a 429 on any method and a 5xx on GET, HEAD and PUT, at most 3 times. It waits for `Retry-After` (seconds or an HTTP date, capped at 60 s) or else backs off 1, 2 and 4 s, and prints one line on stderr per retry. A POST or DELETE is never retried on a 5xx, because it may already have been applied. `transitionIssue` keeps its own retry on 409. When a command ends, `handleJira` calls `cancelPendingRetries()`: a request that ran next to the one that failed (`get` reads the issue and its remote links together) stops waiting and is not resent, so af exits at once.

### Jira Attachments

```bash
af jira attachments MR-4                  # ID, filename, size, type, date added and author
af jira download MR-4                     # every attachment of the issue
af jira download 10046 10113              # those attachments (IDs are bare digits, unique site-wide)
af jira download MR-4 --name '*.png'      # * is any run, ? one character, case ignored
af jira download MR-4 --out ./shots       # into a directory of your choice
af jira download 10046 --out - | less     # one attachment's bytes on stdout
```

- **Listing.** `af jira attachments KEY` reads `GET /issue/{key}?fields=attachment`; `--json` prints the raw `fields.attachment` array. `af jira get KEY` shows the same table as an `## Attachments (<n>)` section between Remote Links and Custom Fields, followed by a `Download: af jira download KEY` hint, and omits it when there are none. It comes from the response `get` already fetches (`fields=*all`), and `get --json` is unchanged. Filenames are untrusted: in a table cell, `|` is escaped and control characters show as `_`.
- **Positional forms.** `download` takes one issue key or one or more attachment IDs, never both (a repeated ID counts once); any other argument is an error that names it and both forms. `--name` keeps the attachments whose filename matches; a pattern that matches nothing exits 1 and lists the filenames. An issue without attachments prints a notice on stderr and exits 0.
- **Destination.** Without `--out`, each run creates a new, empty folder in the OS temp directory (`af-jira-<KEY>-…`, for example `af-jira-MR-4-Xy12Ab`, or `af-jira-attachments-…`) and prints the folder's and each file's absolute path. Nothing lands in the working tree, so downloads never show up in `git status`, never get committed by accident, and never make `af stop-hook` run E2E. `--out <dir>` writes there, creating it when missing: a regular file with the same name and size is skipped (`(already present)`, since an attachment never changes), and anything else in the way is a conflict that stops the run before any download, unless `--force` (which still never replaces a directory). `--out -` streams exactly one attachment to stdout and cannot be combined with `--json`. `--force` needs `--out <dir>`.
- **Output.** One header line (`Downloaded <n> attachment(s) from MR-4 to <folder>`), then `<id>  <size>  <path>` per file, the absolute path last; failures go to stderr and make the exit code 1, while the other files still download. `--json` prints `{ directory, files: [{ id, filename, path, size, mimeType, status, error? }] }`, `status` being `downloaded`, `skipped` or `failed`; `directory` is `null` when no folder was used (an issue without attachments, or every file failing before any request).
- **How bytes are fetched.** From `GET /rest/api/3/attachment/content/{id}?redirect=false`, built from the configured base URL and the ID (never the metadata's `content` URL): with `redirect=false` Jira serves the bytes itself and reports errors in its JSON envelope. The shared helper `atlassian/lib/download.ts` (also used by `af confluence download`) turns each untrusted name into one safe path component (NFC; `/`, `\` and control characters become `_`; `.`, `..` or empty become `attachment-<id>`; at most 255 bytes, keeping the extension) and gives names that collide ignoring case `-<id>` before the extension. It writes each file to an exclusively created `.af-<random>.part` and renames it into place only when the byte count matches the metadata size. It follows redirects itself, sending `Authorization` only to the configured site's origin (Atlassian's pre-signed media URLs get none), and runs at most 4 metadata requests and 4 downloads at once (`mapWithConcurrency` in `utils/concurrency.ts`).

### Bitbucket Command

The `af bitbucket` command (alias `af bb`) manages Bitbucket Cloud pull requests, comments, tasks, and pipelines.

**Authentication is separate from Jira/Confluence.** Atlassian API tokens scoped for Jira do not authenticate against Bitbucket Cloud (verified — they return 401). Bitbucket Cloud requires its own credentials:

```
BITBUCKET_USERNAME=<bitbucket username or workspace token label>
                   # falls back to ATLASSIAN_EMAIL / JIRA_EMAIL
BITBUCKET_API_TOKEN=<workspace API token or app password>
                   # BITBUCKET_APP_PASSWORD also accepted as a legacy alias
```

Generate a workspace API token at `https://bitbucket.org/<workspace>/workspace/settings/api-tokens` (recommended for automation) or an app password at `https://bitbucket.org/account/settings/app-passwords/`.

```bash
# Pull requests
af bb pr list [--state OPEN|MERGED|DECLINED|SUPERSEDED|ALL] [--mine | --author Q]
              [--draft | --ready] [--checks]
af bb pr mine [--state OPEN|MERGED|DECLINED|SUPERSEDED|ALL] [--workspace W] [--limit N]
              [--draft | --ready] [--checks]
af bb pr get <id>                           af bb pr diff <id>
af bb pr create --title T [--from B] [--to B] [--description / --description-file F]
                [--reviewers a,b] [--draft]
af bb pr update <id> [--title T] [--description / --description-file F] [--reviewers a,b]
                     [--ready | --draft]
af bb pr ready <id>                         af bb pr draft <id>    # = pr update --ready / --draft
af bb pr approve <id>                       af bb pr unapprove <id>
af bb pr request-changes <id>
af bb pr merge <id> [--strategy merge_commit|squash|fast_forward] [--close-source]
af bb pr decline <id>

# PR comments — body shape determined by flags on `add`
af bb pr comment list <pr-id> [--resolved | --unresolved]   # filter by thread state
af bb pr comment get <pr-id> <cid>
af bb pr comment add <pr-id> --body / --body-file
                              [--file PATH --line N]   # inline anchor
                              [--reply-to CID]         # reply
af bb pr comment update <pr-id> <cid> --body / --body-file
af bb pr comment delete <pr-id> <cid>
af bb pr comment resolve <pr-id> <cid>      af bb pr comment reopen <pr-id> <cid>

# PR tasks — standalone or anchored to a comment
af bb pr task list <pr-id> [--resolved | --unresolved]      # filter by task state
af bb pr task add <pr-id> --body / --body-file [--on-comment CID]
af bb pr task update <pr-id> <tid> [--body / --body-file] [--resolved | --unresolved]
af bb pr task delete <pr-id> <tid>

# Pipelines
af bb pipeline list [--branch B] [--status PENDING|IN_PROGRESS|SUCCESSFUL|FAILED|...]
af bb pipeline get <uuid|build-number>
af bb pipeline trigger [--branch B] [--commit SHA] [--custom NAME] [--var k=v]
af bb pipeline stop <uuid>
af bb pipeline steps <uuid>
af bb pipeline logs <pipeline-uuid> <step-uuid> [--follow]
af bb pipeline schedule list
af bb pipeline schedule create --branch B --cron "<7-field pattern>"
                               (--custom NAME | --selector TYPE[:PATTERN])
af bb pipeline schedule delete <schedule-uuid>
af bb pipeline schedule enable <schedule-uuid>     af bb pipeline schedule disable <schedule-uuid>

# Repository downloads — files attached to the repository, outside git
af bb downloads list
af bb downloads get [<name>...] [--name PATTERN] [--out <dir|->] [--force]
af bb downloads upload <file>... [--as NAME]
af bb downloads delete <name>...

# PR review/gate state (read-only)
af bb pr activity <id> [--limit N]          af bb pr reviewers <id> [--pending]
af bb pr status <id>                        # build/commit statuses, grouped by commit

# Read surface — inspect the remote without a clone (all read-only)
af bb whoami                                # authenticated account (GET /user)
af bb repo list [--query Q] [--role R] [--sort S]   af bb repo get
af bb branch list [--query Q] [--sort S]    af bb branch get <name>
af bb tag list [--query Q] [--sort S]       af bb tag get <name>
af bb commit list [--branch B] [--include REF] [--exclude REF] [--limit N]
af bb commit get <sha> [--diff | --diffstat | --patch]
af bb src read <path> [--ref REF]           af bb src ls [path] [--ref REF] [--recursive]
af bb diff <spec> [--stat]                  # e.g. main..feature; /diff + /diffstat revspec

# Account-id lookup helper
af bb members [--query Q]
```

Reviewers must be passed as Bitbucket Cloud account IDs (not usernames). Use `af bb members --query <name>` to look them up.

`pr mine` lists the pull requests _authored_ by the authenticated account across **every workspace it belongs to** (`GET /user/workspaces`, then `GET /workspaces/{ws}/pullrequests/{uuid}` per workspace), merged newest-updated first with a Repo column. It needs no repository, and only an explicit `--workspace` narrows it — `af.json` and the git remote are deliberately ignored. A workspace answering 403/404 is skipped with a warning on stderr (exit stays `0`); any other error exits `1`. `--limit N` returns the N most recently updated across workspaces and stops paging early; without it every page is drained, so pair `--state ALL` with `--limit`. It needs the Account read scope (like `whoami`), and a workspace/repository _access token_ authenticates as a bot, so "mine" is then the bot's PRs. `pr list --state ALL` sends every state explicitly (Bitbucket returns only `OPEN` when `state` is omitted).

The `pr list` and `pr mine` tables always show **Review** — `✓n` approvals (the author's own approval excluded), `✗n` changes requested, `○n` reviewers who have neither approved nor requested changes; `—` for none, `?` when the response carried no `participants` — and **Tasks**, the open-task `task_count` (`—` for none). Both cost no extra requests: the PR list endpoints omit `participants`/`reviewers` by default, so the list calls request them with the `fields=+values.participants,+values.reviewers` partial-response parameter (set through `URLSearchParams`, so `+` goes out as `%2B`; a literal `+` decodes as a space and matches nothing), re-applied to every `next` page URL through `bbPaginate`'s `mapNext` hook.

`--checks` on `pr list` and `pr mine` adds **Builds** and **Conflicts** columns for the displayed pull requests (after the `--mine` filter and `--limit`), fetched only for **OPEN** ones — other rows show `—` and cost nothing. Builds summarizes the statuses of the source **head commit** only (`✗ n failed` > `○ n stopped` > `⟳ n running` > `✓ n passed`), and Conflicts reads the first page of `…/pullrequests/{id}/conflicts` (`✗ n`, `✗ n+` when more pages exist without a total, or `✓ none`). At most 4 PRs are fetched at once, each running `…/statuses?pagelen=100` and `…/conflicts` in parallel, so the cost is about three requests per listed open PR (statuses, plus conflicts and its redirect), more when a PR has many build statuses — against the 1,000 requests/hour a personal token gets. A signal that cannot be fetched renders `?` and is reported on stderr as one grouped warning per signal and cause (e.g. `Warning: conflicts unavailable for 12 pull requests (HTTP 401: …)`). Signals are informational: they never change the exit code. `--json` output stays the raw PR array (which now also carries `participants` and `reviewers`); `--checks --json` makes no signal requests and prints a notice on stderr. No merge verdict ("mergeable"/"blocked") is shown, because Bitbucket Cloud has no public merge-check API (BCLOUD-22014) and branch restrictions need repository admin and omit project-level rules; use `pr status <id>` for the full per-commit build breakdown.

**Drafts.** `pr create --draft` opens a draft; `pr update <id> --ready` (alias `pr ready <id>`) marks it ready for review, and `pr update <id> --draft` (alias `pr draft <id>`) moves an open pull request back to draft. Bitbucket has no ready endpoint: `draft` is a field of the pull request PUT, so `--ready` / `--draft` combine with `--title`, `--description` / `--description-file` and `--reviewers` in one request (`pr update 42 --description-file final.md --ready`). Reviewers on a draft are not notified until it is marked ready, and a draft cannot be merged: when `pr merge` fails, af fetches the pull request (only then) and, if it is a draft, names `af bb pr ready <id>`. `pr update` and its aliases fetch the pull request before they write. One that is not `OPEN` is an error, and nothing is sent; `--ready` / `--draft` alone on a pull request already in that state prints a notice, sends no PUT and exits `0` (with `--json`, the fetched pull request goes to stdout and the notice to stderr); no change flag at all is an error. `draft` is sent only when it changes. Every PUT resends the current title, description and reviewers for the fields the user did not change: how Bitbucket treats a PUT that leaves fields out is unverified (reports say a PUT without `title` is rejected and one without `reviewers` clears them), so af takes the conservative route. Its costs are that an edit made in Bitbucket between the GET and the PUT is overwritten, and that a resent reviewer list containing an inactive user is rejected; the error then suggests `--reviewers`. The resend set lives in `buildPullRequestUpdate` (`bitbucket/lib/update.ts`). `--reviewers` replaces the whole list, so `--reviewers ""` clears it. In the `pr list` / `pr mine` tables a draft's State reads `OPEN (draft)`. `--draft` / `--ready` there keep only drafts, or only pull requests that are not drafts: the filter goes out as `q` (`draft=true` / `draft=false`, joined to the `--author` clause with `AND`) and is set again on every `next` page URL, so `--limit`, `--mine`, `--checks` and `--json` all see the filtered set.

**Pipeline schedules.** `pipeline schedule list | create | delete | enable | disable` use `…/pipelines_config/schedules`; the argument checks and the POST body live in `bitbucket/lib/schedules.ts`.

- `create` needs `--branch`, `--cron` and the pipeline to run: `--custom NAME` for a custom pipeline, or `--selector TYPE[:PATTERN]` for another definition (`default`, `branches:main`). The schedule is created enabled and runs the branch's head commit.
- `--cron` is Bitbucket's 7-field pattern (seconds minutes hours day-of-month month day-of-week year), evaluated in UTC: `0 0 2 * * ? *` is 02:00 UTC every day. A 5-field crontab pattern is rejected before any request, with the 7-field equivalent when its day-of-week is `*`; it is not converted, since the day-of-week numbers differ between the two forms.
- Bitbucket's PUT changes only `enabled` (a cron pattern sent there is ignored, BCLOUD-23880), so there is no `update`: delete the schedule and create a new one.
- A schedule UUID is accepted with or without braces and goes out percent-encoded. A schedule just created can take a moment to appear in `list`.
- A run against `avantmedialtd/sandbox` on 2026-12-16 confirmed all five actions with an API token, and that `custom`, `default` and `branches:<name>` selectors are accepted. Bitbucket does not check that the named pipeline exists in `bitbucket-pipelines.yml`.
- **Getting a step's output instead.** Have the step upload it to the repository's Downloads (`af bb downloads upload`, or Atlassian's `bitbucket-upload-file` pipe) and fetch it with `af bb downloads get`.
- **No `pipeline artifacts`.** Bitbucket Cloud has no public API for step artifacts (BCLOUD-19330). The endpoint the web UI uses (`/internal/repositories/…/pipelines/{uuid}/artifacts`) answers an API token with 403 "This API is not accessible by this authentication mechanism" (checked 2026-12-16). Atlassian's workaround is to upload the files to the repository's Downloads from the pipeline.

**Repository downloads.** `af bb downloads list | get | upload | delete` (`download` is an alias) manage the files of `…/repositories/{ws}/{repo}/downloads`. The argument checks live in `bitbucket/lib/downloads.ts`.

- A download is identified by its name. `upload` stores each file under its base name, or under `--as NAME` when one file is given, and **replaces** a download of the same name. Every path is checked to be a regular file before anything is sent, and two files that would get the same name are an error. Files go one request each, as a multipart `files` field read from disk as it is sent (`bbUpload` in `bitbucket/lib/request.ts`).
- `get` without a name fetches every download; names select exactly, and `--name` narrows by pattern. A name that does not exist, or a pattern that matches nothing, lists the names and exits 1 before any download. `--out`, `--force`, `--json` and the fresh temporary folder (`af-bitbucket-<repo>-…`) work as for `af jira download` (see Jira Attachments), through the same helper. A download has no ID, so the helper gets its position in the listing as one (the `id` in `--json`); the untrusted name never serves as an ID, because an ID goes into the local filename when two names collide. The bytes come from `…/downloads/{name}`, built from the name; Bitbucket redirects to the file's storage URL, which is fetched without credentials.
- `delete` takes one or more names.
- All four reject unknown options, and `--json` prints the raw listing, the download summary, or `{ files: [{ path, name, size }] }` for `upload`.
- **Plan.** A workspace on the Free plan gets HTTP 402 with a plain-text body for every Downloads call; af turns that into a message naming the Standard or Premium plan.
- A run on 2026-12-16 confirmed `list` and `get` with an API token against a public repository. `upload` and `delete` follow the API spec but could not be run for real, because the sandbox workspace is on the Free plan.

`pr comment list` and `pr task list` accept `--resolved` / `--unresolved` (mutually exclusive) to filter by resolution state; the filter also narrows `--json` output. Comment resolution is a _thread_ property, so the filter keeps or drops whole threads by their root comment's state — the replies of a matching thread are retained. Tasks carry per-task state, so their filter is a flat match.

The read surface is intentionally read-only (every command is a GET) and mirrors the `af sonar` inspection shape. `pr status` is informational and always exits `0` even when a status is `FAILED` — gate it in scripts via `--json`. `commit list` and `pr activity` are bounded by `--limit` (default 25); `repo`/`branch`/`tag` lists drain all pages. `src read`/`src ls`/`commit list` default to the repository's main branch when `--ref`/`--branch` is omitted. `whoami` needs the token's Account read scope. Write-to-repo, `status` publishing, and repo administration are deliberately out of scope (later tiers).

The target workspace and repo are resolved in this order:

1. `--workspace W --repo R` flags (highest priority)
2. `af.json`:
    ```json
    {
        "bitbucket": {
            "workspace": "myws",
            "repo": "myrepo"
        }
    }
    ```
3. The git origin remote, if it points at `bitbucket.org`, `ssh.bitbucket.org`, or `altssh.bitbucket.org`
4. Error with help text

Every subcommand supports `--json` to emit raw API responses.

`--body-file` and `--description-file` take a path, or `-` to read stdin (`af bb pr comment add 42 --body-file - <<'AF_BODY'`); the text is sent as typed and Bitbucket renders it as markdown. Comment and task bodies must not be empty. `pr create`, `pr update`, `pr ready`, `pr draft`, `pr comment …` and `pr task …` reject unknown options and extra positionals (`pr ready` and `pr draft` accept only `--json`, `--workspace` and `--repo`), and every subcommand accepts `--name=value`.

### SonarQube Command

The `af sonar` command provides read-only inspection of a self-hosted SonarQube instance, focused on PR quality-gate visibility. It is intentionally companion-shaped to `af bb pr`: the same numeric PR id identifies both sides.

**Authentication** uses a Sonar-specific bearer token. Atlassian / Bitbucket credentials are not interchangeable.

```
SONAR_TOKEN=<user token>           # required
SONAR_BASE_URL=https://...          # optional, falls back to sonar.host.url
                                    # in sonar-project.properties
```

**Project key resolution** walks the same path `sonar-scanner` does:

1. `--project <key>` flag (highest priority)
2. `sonar.projectKey` in `sonar-project.properties` (walking up from cwd)

There is intentionally no `af.json` config block for Sonar — the properties file is the canonical source of truth.

```bash
# Primary use case: combined gate + top issues + measures for a Bitbucket PR
af sonar pr 42                 # explicit PR id
af sonar pr                    # auto-detect from current branch's open BB PR
af sonar pr 42 --issues        # full new-issues list (not just top 4)

# Main-branch gate
af sonar gate

# All PRs known to SonarQube
af sonar prs

# Raw JSON for scripting
af sonar pr 42 --json
```

**Exit codes**: `af sonar pr` and `af sonar gate` exit non-zero when the SonarQube quality gate status is `ERROR`, making them suitable for use in scripts and CI.

**PR auto-detection** (`af sonar pr` without an id) uses the existing `bitbucket/lib/` client to find the current git branch's open PR. It returns distinct errors for zero PRs, multiple PRs, missing Bitbucket credentials, and detached HEAD — each suggesting `af sonar pr <id>` as the escape hatch.

**Out of scope for this command** (deferred to follow-ups): SonarCloud support, mutating operations (issue assign/transition), hotspots, scanner wrapping, and inline Sonar gate status in `af bb pr` output.

### Confluence Command

The `af confluence` command manages Confluence pages. It mirrors the `af jira` pattern with full CRUD operations:

```bash
af confluence get <page-id>              # Get page content
af confluence list <space-key>           # List pages in a space
af confluence search "<cql or words>"    # Search with CQL, or plain words
af confluence create --space KEY --title "Title" --body "Content"
af confluence create --space KEY --title "Title" --body-file ./doc.md
af confluence update <page-id> --body-file ./updated.md
af confluence delete <page-id>
af confluence tree <page-id>             # Show page hierarchy
af confluence comment <page-id> --body "Comment text"   # --add is an alias of --body
af confluence label <page-id> --add "label-name"
af confluence attach <page-id> ./file.pdf
af confluence attachments <page-id>      # ID, filename, size and type
af confluence download <page-id>         # every attachment of the page
af confluence download <att-id> --out -  # one attachment's bytes on stdout
af confluence spaces                     # List all spaces
```

The Confluence client uses the v2 API (`/wiki/api/v2/`) for most operations and falls back to v1 (`/wiki/rest/api/`) for search (CQL), label management, and attachment uploads. Page content is stored as ADF (Atlassian Document Format), with automatic markdown conversion.

`af confluence search` uses `GET /wiki/rest/api/search`. A query is CQL only when it starts with a known CQL field (`title`, `text`, `type`, `space`, `label`, …; optionally after `(` or `NOT`) followed by an operator or `in (`. Anything else is sent as `text ~ "<words>"`, with quotes and backslashes escaped (`toCql` in `confluence/lib/cql.ts`), so `NODE_ENV=production` and `how to sign in (SSO)` are words. `--cql` sends the query as written (for a field af does not know) and `--text` searches it as words. Several positionals are joined with a space. `search` rejects unknown options, and everything after a bare `--` is a search word (`af confluence search -- curl --insecure`). Results without `content` (spaces, users) render from the result's own title, type and url.

`--body-file` takes a path, or `-` to read stdin, on `create`, `update` and `comment` (`af confluence comment <page-id> --body-file - <<'AF_BODY'`). `--body` with `--body-file` is an error. `create`, `update`, `comment` and `download` reject unknown options and extra positionals (`search` rejects unknown options); every subcommand accepts `--name=value`.

**Embedded images.** `af confluence get` and `comments` show embedded media as `media:` references (see `adf-media.ts` under Atlassian Configuration).

- Confluence media nodes carry no `alt`. When some media node of the page lacks one, `get` fetches every page of the page's attachments once and names each node by the attachment whose `fileId` equals its `id`. `comments` and `--json` make no lookup.
- `update` reconciles the new body against the body it already fetches for the version number (`textToAdfKeepingMedia`), doing the same lookup only when needed. A kept image therefore comes back exactly: no `alt` added, and its `contentId-…` collection and sizes kept. `updatePage` returns `{ page, removed }`, and media the new body drops are named in a warning on stderr (exit 0).
- `create` and `comment` send default attributes. Confluence fills in the collection, and it renders a reference copied from another page.

`af confluence attachments <page-id>` lists one page of results (`--limit`, default 50) with each attachment's ID (`att<digits>`), so a single one can be downloaded. `af confluence download` takes one page ID (bare digits) or one or more attachment IDs, never both. For a page it reads every page of `GET /wiki/api/v2/pages/{id}/attachments?limit=250` (250 is the maximum), following each site-relative `_links.next`; for IDs it reads `GET /wiki/api/v2/attachments/{id}`. Each file comes from `{base}/wiki{downloadLink}`, which redirects to a pre-signed media URL that is fetched without credentials; an attachment whose `downloadLink` does not start with `/` fails, and nothing is fetched for it. `--name`, `--out <dir|->`, `--force`, `--json`, the output and the fresh temporary folder (`af-confluence-<page-id>-…` or `af-confluence-attachments-…`) work as for `af jira download` (see Jira Attachments), through the same helper.

### Adding New Commands

To add a new command:

1. Create a command handler in `commands/your-command.ts`
2. Export an async handler function that returns exit code
3. Add routing logic to `router.ts`
4. Update help content in `commands/help.ts`
5. Add tests for the new command

If the command takes prose (a body, description or comment), give each prose flag a `-file` twin and resolve it with `readProse` from `utils/text-input.ts` (a path, or `-` for stdin; never unescape `\n`). Declare a `StrictRule` for it and call `checkStrictArgs` from `utils/cli-args.ts` at the end of argument parsing, so unknown options and unquoted words fail instead of being ignored.

Example:

```typescript
// commands/your-command.ts
import { success, error } from '../utils/output.ts';

export async function handleYourCommand(arg: string): Promise<number> {
    if (!arg) {
        error('Error: argument required');
        return 1;
    }
    // ... command logic
    success('Command completed!');
    return 0;
}

// router.ts
import { handleYourCommand } from './commands/your-command.ts';

// Add routing:
if (command === 'your-command') {
    return await handleYourCommand(subcommand);
}
```

### Publishing: `package.json` `files` allowlist

The published npm tarball is an allowlist, not a denylist. Every top-level directory that ships at runtime must be listed in `package.json`'s `files` array — otherwise the code works locally but fails in the published package with `Cannot find module …`.

When adding a new top-level directory (e.g. a new integration like `bitbucket/`), add a matching `<dir>/**/*.ts` entry to `files` in the same change. Verify with `npm pack --dry-run` if unsure.

### Release Flow

Releases are automated and tag-driven (see `.claude/commands/release.md` and `.github/workflows/release.yml`):

- **`package.json` `version` is the npm source of truth.** The publish workflow derives the version from the pushed `v*` tag and refuses to publish if it disagrees with `package.json`.
- **`bun run bump <patch|minor|major|x.y.z>`** (`scripts/bump-version.ts`) rewrites only the `version` line in `package.json`. It does not commit or tag (`--dry-run` previews; `--force` allows an explicit downgrade).
- **`/release`** (run on `master`) orchestrates a full release: pick the bump, synthesize curated `releases/<tag>.md` notes from archived OpenSpec changes, approval gate, then bump → commit → annotated tag → `git push --follow-tags`.
- **Pushing a `v*` tag** triggers `.github/workflows/release.yml`: pre-publish guards (tag↔version match, tag on `master`, notes present, not already published) → CI gates → `npm publish --provenance --access public` → GitHub Release. The publish is resumable, so a failed Release step can be recovered by re-running the workflow.
- **Release infra is dev-only** — `scripts/bump-version.ts`, `releases/`, and the workflow are not in the published tarball (the `files` allowlist excludes them).
- **Authentication is npm trusted publishing (OIDC)** — no `NPM_TOKEN` secret. The workflow job carries `id-token: write`, and npm exchanges that identity for a short-lived publish credential, which also produces provenance. Two details make or break it: `actions/setup-node` must **not** set `registry-url` (it writes an empty `_authToken` into `.npmrc` and fails with `ENEEDAUTH` before OIDC is tried), and npm must be **>= 11.5.1** (older CLIs never attempt the exchange), so the workflow installs `npm@^11.15.0` explicitly.
- **One-time**: on npmjs.com, add a Trusted Publisher to `@avantmedia/af` — GitHub Actions, repo `avantmedialtd/artifex`, workflow `release.yml`, no environment. A local `npm publish` is blocked by a CI-only `prepublishOnly` guard.

**Guardrails**

OpenSpec proposals should always have a good title.
