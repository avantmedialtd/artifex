# Artifex

**`af`** is a command-line tool for driving the services you already use — **Jira, Confluence, Bitbucket, SonarQube, and Jenkins** — straight from the terminal, alongside the local dev chores that surround them (dependency upgrades, OpenSpec changes, git worktrees, E2E runs).

Every command is non-interactive, scriptable, and speaks structured JSON — which makes `af` especially effective as a tool surface for **AI coding agents** (Claude Code and friends). One consistent CLI lets an agent read and act on your real systems: triage a Jira issue, read a Bitbucket PR diff, resolve review comments, check a SonarQube gate, or tail a Jenkins build — without a browser in the loop.

> **Note:** Artifex is in active development. Commands and flags may change as the project evolves.

## Why Artifex

- **One CLI, many services** — Jira, Confluence, Bitbucket, SonarQube and Jenkins behind a single `af` command with consistent verbs (`get` / `list` / `search` / `create` / `update`).
- **Agent-friendly by design** — non-interactive, deterministic, and `--json` on most commands, so an AI agent can parse output and chain calls instead of clicking through web UIs.
- **One auth surface** — credentials come from a per-user `chmod 600` file that stays out of the environment, or from environment variables (or a `.env` file); no per-command login dance.
- **Fast** — runs TypeScript directly via the bundled [Bun](https://bun.sh) runtime, no build step.
- **Workflow-aware** — first-class support for the OpenSpec change workflow plus git worktree and release automation helpers.

## Installation

### Prerequisites

- [Node.js](https://nodejs.org) 16 or higher

The [Bun](https://bun.sh) runtime ships as a bundled dependency and is installed automatically — you do **not** need to install Bun separately to run `af`.

### Install from npm

```bash
npm install -g @avantmedia/af
```

The `af` command is then available globally.

### Install from source

For contributors working on Artifex itself (this path needs Bun installed locally for tests and formatting):

```bash
git clone https://github.com/avantmedialtd/artifex.git
cd artifex
bun install
bun link
```

`af` runs on macOS, Linux, and Windows.

## Authentication & configuration

Service commands read each credential from an environment variable, or else from a per-user credentials file. Export the variables in your shell or drop them in a `.env` file in your project directory — Bun loads `.env` automatically. The variable names below work in all three places.

### Credentials file (recommended)

Put the variables in `~/.config/artifex/credentials.env` (or `$XDG_CONFIG_HOME/artifex/credentials.env`, or any path in `AF_CREDENTIALS_FILE`). Restrict the file before you write a token to it:

```bash
mkdir -p ~/.config/artifex
touch ~/.config/artifex/credentials.env
chmod 600 ~/.config/artifex/credentials.env
cat > ~/.config/artifex/credentials.env <<'AF_CREDENTIALS'
ATLASSIAN_BASE_URL=https://your-domain.atlassian.net
ATLASSIAN_EMAIL=you@example.com
ATLASSIAN_API_TOKEN=your-api-token
AF_CREDENTIALS
af auth status   # where each variable comes from; never prints a value
```

- **The environment wins.** A variable set in the environment or in `./.env` is used as before, and the file supplies the variables the environment leaves unset. The file works like a `.env` that every directory shares, so a project can still set values of its own in its `.env`. `af auth status` shows which of the two each variable comes from.
- **A token from the file only goes to a base URL from the file.** A base URL from the environment or `./.env` next to a token from the file is refused before anything is sent, because whoever can set either could otherwise point af at their own host and receive the token. A project that uses another site sets both its base URL and its token (`ATLASSIAN_BASE_URL` and `ATLASSIAN_API_TOKEN`, `JENKINS_BASE_URL` and `JENKINS_API_TOKEN`, or `SONAR_BASE_URL` and `SONAR_TOKEN`). For SonarQube, a token from the file also needs `SONAR_BASE_URL` in the file: `sonar.host.url` in `sonar-project.properties` is only used with a token from the environment. Bitbucket Cloud's host is fixed, so its values mix freely. `af auth status` names a pairing that would be refused and exits 1.
- **File values stay inside af.** They are never copied into the environment, so `env`, `printenv` and the commands af runs (such as the `af stop-hook` command) never see them.
- **Like ssh, af refuses a file that other users can read or write, or that you do not own**, and names the `chmod 600` fix. These checks apply on macOS and Linux; on Windows the file is protected by your user profile's access control lists. A default file that af is not allowed to open (in a CI container that runs with another user's home directory, for example) is skipped, and `af auth status` says so.
- **af never sends the file to a service.** The `-file` flags, `af jira attach`, `af confluence attach` and `af bb downloads upload` refuse the credentials file, also through a symbolic or hard link.
- **Proxy variables still apply.** Variables such as `HTTPS_PROXY` are honored as usual, so an environment you do not control can still route af's requests through a proxy of its choosing. Over HTTPS the proxy does not see the token unless the TLS settings in that environment also trust it.

**Using af from an AI coding agent.** The file keeps tokens out of the environment and out of the project directory, where an agent's shell could read them with `env` or `cat .env`. The agent still runs as you, so also stop its own tools from reading the file. In Claude Code, for example:

```json
{
    "permissions": {
        "deny": ["Read(~/.config/artifex/**)", "Edit(~/.config/artifex/**)"]
    },
    "sandbox": {
        "enabled": true,
        "allowUnsandboxedCommands": false,
        "excludedCommands": [
            "af auth *",
            "af jira *",
            "af confluence *",
            "af bb *",
            "af bitbucket *",
            "af jenkins *",
            "af sonar *"
        ]
    }
}
```

- The deny rules stop Claude's file tools, and the sandbox enforces them for shell commands. The excluded commands run outside the sandbox, which is how af itself can still read the file.
- Exclude only the service commands, not `af *`: `af stop-hook` runs the command from `af.json`, and an excluded command runs without the sandbox's limits.
- Claude Code keeps a call with a heredoc or a redirection in the sandbox even when it matches an entry. There af cannot open the file and says so in its error; write the text to a file and pass `--body-file <path>` instead of `--body-file - <<'AF_BODY'`.
- Install af from npm rather than linking a checkout the agent can edit, since an agent that can change af's code can change what it does with the tokens.

This narrows what an agent can reach. It is not a hard boundary: anything that can run arbitrary programs as you, outside a sandbox, can read the file.

### Atlassian (Jira + Confluence)

```bash
ATLASSIAN_BASE_URL=https://your-domain.atlassian.net
ATLASSIAN_EMAIL=you@example.com
ATLASSIAN_API_TOKEN=your-api-token
```

Legacy `JIRA_BASE_URL` / `JIRA_EMAIL` / `JIRA_API_TOKEN` are accepted as fallbacks; when both are set, `ATLASSIAN_*` wins. Generate an API token at <https://id.atlassian.com/manage-profile/security/api-tokens>.

### Bitbucket Cloud

Bitbucket uses **separate** credentials — an Atlassian token scoped for Jira does **not** authenticate against Bitbucket Cloud.

```bash
BITBUCKET_USERNAME=your-bitbucket-username   # falls back to ATLASSIAN_EMAIL / JIRA_EMAIL
BITBUCKET_API_TOKEN=your-workspace-api-token # BITBUCKET_APP_PASSWORD also accepted (legacy)
```

Create a workspace API token at `https://bitbucket.org/<workspace>/workspace/settings/api-tokens` (recommended for automation) or an app password at <https://bitbucket.org/account/settings/app-passwords/>.

### SonarQube

```bash
SONAR_TOKEN=your-user-token        # required
SONAR_BASE_URL=https://sonar.example.com   # optional; falls back to sonar.host.url
                                            # in sonar-project.properties
```

### Jenkins

```bash
JENKINS_BASE_URL=https://jenkins.example.com
JENKINS_USER=your-username
JENKINS_API_TOKEN=your-api-token
```

### `af.json` (per-project settings)

Optional project-level config lives in an `af.json` at the repo root:

```json
{
    "bitbucket": { "workspace": "myws", "repo": "myrepo" },
    "jira": {
        "customFields": {
            "storyPoints": { "id": "customfield_10016" },
            "sprint": { "id": "customfield_10020", "type": "sprint" }
        }
    },
    "stopHook": {
        "ignoredPaths": ["openspec/", "docs/"],
        "command": "npm run test:e2e"
    }
}
```

For Bitbucket, the workspace/repo are resolved from `--workspace`/`--repo` flags first, then `af.json`, then the git `origin` remote if it points at `bitbucket.org`, `ssh.bitbucket.org`, or `altssh.bitbucket.org`.

## Commands

Run `af help` for the full list, or `af help <command>` for details on any one. Many read commands accept `--json` for structured, machine-readable output.

### Jira

Manage issues end-to-end, including custom fields, workflow transitions, moves,
worklogs, and (for Jira Software) ranking and sprints.

```bash
af jira get PROJ-123                       # Issue details (renders custom fields when present)
af jira list PROJ --limit 20               # List project issues
af jira list PROJ --show-field storyPoints # Add custom-field columns
af jira search "status = Open AND assignee = currentUser()"
af jira create --project PROJ --type Bug --summary "Title" --field storyPoints=5
af jira update PROJ-123 --field storyPoints=8
af jira update PROJ-123 --parent PROJ-100   # Reparent / set epic
af jira link PROJ-123 --to PROJ-456 --type "Blocks"
af jira fields --project PROJ --type Story  # Required + allowed values for create
af jira editmeta PROJ-123                   # Editable fields for an existing issue
af jira projects                            # List visible projects
af jira request types SD                    # Jira Service Management: request types of a service desk
af jira request fields SD "Report an incident"   # Fields and valid values of a request type
af jira request create --service-desk SD --request-type "Report an incident" \
    --summary "VPN down" --field Impact=High    # A request with its Customer Request Type
```

**Workflow transitions** carry resolution, comment, and screen fields — so an
agent can close an issue _correctly_ instead of leaving it resolved with no
resolution:

```bash
af jira transitions PROJ-123                                 # Lists transitions + which need a screen
af jira transition PROJ-123 --to Done --resolution Fixed --comment "Shipped in v1.2"
```

**Comments, worklogs, watching, voting:**

```bash
af jira comment PROJ-123 --body "Note" --visibility "Administrators"   # --add is an alias of --body
af jira comment edit PROJ-123 10042 --body "Edited"
af jira comment delete PROJ-123 10042
af jira worklog add PROJ-123 --time 2h --comment "Investigated root cause"
af jira worklog list PROJ-123
af jira watch PROJ-123      # unwatch / vote likewise
```

**Multi-line text.** Comment and description bodies are markdown, converted to
Jira's document format. Every prose flag has a `-file` twin that takes a path,
or `-` to read standard input: `--body-file`, `--description-file` and
`--comment-file`. For anything longer than a line, feed a quoted heredoc to the
`-file` flag:

```bash
af jira comment PROJ-123 --body-file - <<'AF_BODY'
## Summary

- First point
AF_BODY
```

- Inside `"double"` or `'single'` quotes, `\n` stays a backslash and an `n`: the
  shell never turns it into a newline, so the comment shows `\n` literally. Double
  quotes also run `` `backticks` `` as commands and expand `$VARS` before af sees
  the text. A quoted heredoc (`<<'AF_BODY'`) passes the text through unchanged.
- Keep the closing `AF_BODY` at the start of its line; an indented one never ends
  the heredoc.
- If your shell or agent harness rejects multi-line commands, write the text to a
  file and pass the path instead: `--body-file notes.md`.
- Avoid `echo "…\n…" |`, whose result depends on the shell, and `printf "$text"`,
  which treats `%` as a format directive. `"$(cat <<'EOF' …)"` breaks in macOS
  `/bin/bash` 3.2 when the text contains an apostrophe or an unmatched `)`.
- `comment --internal` / `--public` send the text as typed; Jira Service Management
  renders it as wiki markup, not markdown. Version descriptions are plain text.

**Option checking.** Commands that take prose (`comment`, `create`, `update`,
`transition`, `worklog`, `version-create`, `version-update`) reject options they
do not recognize and stray words, and suggest the flag you probably meant. Every
`af jira`, `af confluence` and `af bb` subcommand also accepts `--flag=value`.

**Move** an issue across projects/types (asynchronous bulk API — polled to
completion), and **bulk** operate over a JQL selection:

```bash
af jira move PROJ-123 --to-project NEWPROJ --type Story
af jira bulk transition --jql "project = PROJ AND status = Backlog" --to "To Do"
af jira bulk delete --jql "project = SCRATCH AND created < -90d"
```

**Jira Software** ranking and sprints:

```bash
af jira rank PROJ-123 --above PROJ-99       # Reorder in the backlog
af jira boards --project PROJ
af jira sprints --board 7 --state active
af jira sprint add PROJ-123 --sprint 42     # sprint remove moves it to the backlog
```

Every subcommand supports `--json` for scripting. Run `af jira --help` for the
full command and flag reference.

### Confluence

Full page CRUD plus search, hierarchy, comments, labels, and attachments.

```bash
af confluence get 12345                    # Page content
af confluence list MYSPACE --limit 20      # Pages in a space
af confluence search "title ~ 'Runbook'"   # CQL search
af confluence search Acme root CA          # Plain words, searched as text
af confluence search -- curl --insecure     # After --, words may start with --
af confluence create --space MYSPACE --title "New Page" --body-file ./doc.md
af confluence update 12345 --body-file ./updated.md
af confluence tree 12345                   # Page hierarchy
af confluence comment 12345 --body "Looks good"   # --add is an alias of --body
af confluence attach 12345 ./diagram.png
af confluence spaces                        # List all spaces
```

Page and comment bodies are markdown. `--body-file` takes a path, or `-` to read
standard input, on `create`, `update` and `comment`; feed it a quoted heredoc for
multi-line text (see Jira's **Multi-line text** above):

```bash
af confluence comment 12345 --body-file - <<'AF_BODY'
## Summary

- First point
AF_BODY
```

`create`, `update` and `comment` reject options they do not recognize and stray
words, and suggest the flag you probably meant.

### Bitbucket (`af bb`)

Pull requests, review comments, tasks, and pipelines on Bitbucket Cloud, plus a read-only surface for inspecting repos, refs, commits, source, and PR gate state. `af bb` is a shorthand alias for `af bitbucket`.

```bash
# Pull requests
af bb pr list --state OPEN --mine
af bb pr get 42                            af bb pr diff 42
af bb pr create --title "Fix bug" --source feature/x --destination main \
    --reviewers abc123,def456 --description-file ./pr.md
af bb pr approve 42                        af bb pr merge 42 --strategy squash

# Review comments — inline, replies, and resolution
af bb pr comment add 42 --body "Please rename" --file src/app.ts --line 10
af bb pr comment add 42 --body "Done" --reply-to 100
af bb pr comment resolve 42 100            af bb pr comment reopen 42 100

# Tasks — standalone or anchored to a comment
af bb pr task add 42 --body "Add a test" --on-comment 100
af bb pr task update 42 7 --resolved

# PR review/gate state (read-only)
af bb pr activity 42                       af bb pr reviewers 42 --pending
af bb pr status 42                         # build/commit statuses — "is it green?"

# Pipelines
af bb pipeline list --branch main
af bb pipeline trigger --branch main --custom nightly --var FOO=bar
af bb pipeline logs <pipeline-uuid> <step-uuid> --follow
af bb pipeline schedule list
af bb pipeline schedule create --branch main --custom nightly --cron "0 0 2 * * ? *"   # 02:00 UTC daily
af bb pipeline schedule disable <schedule-uuid>    af bb pipeline schedule delete <schedule-uuid>

# Repository downloads (files attached to the repo; needs a Standard or Premium workspace)
af bb downloads list
af bb downloads upload playwright-report.zip --as report-$BITBUCKET_BUILD_NUMBER.zip   # in a pipeline step
af bb downloads get report-1234.zip                 # into a fresh temp folder; --out <dir|-> to choose
af bb downloads delete report-1234.zip

# Read the remote without a clone (all read-only, all support --json)
af bb whoami                               # Authenticated account + account id
af bb repo list --sort -updated_on         af bb repo get
af bb branch list                          af bb tag list
af bb commit list --branch main --limit 5  af bb commit get <sha> --diff
af bb src read README.md --ref main        af bb src ls src --recursive
af bb diff main..feature --stat            # diff/diffstat for any revspec

# Reviewers must be account IDs — look them up:
af bb members --query alice
```

`--body-file` and `--description-file` take a path, or `-` to read standard
input. Bitbucket renders the text as markdown, exactly as typed. For multi-line
text, feed a quoted heredoc to the `-file` flag:

```bash
af bb pr comment add 42 --body-file - <<'AF_BODY'
## Summary

- First point
AF_BODY
```

`pr create`, `pr update`, `pr comment` and `pr task` reject options they do not
recognize and stray words, and suggest the flag you probably meant.

### SonarQube

Read-only quality-gate visibility, shaped to pair with `af bb pr` (the same numeric PR id identifies both sides). The project key is read from `sonar-project.properties` (or `--project`).

```bash
af sonar pr 42                # Gate + top new issues + measures for PR 42
af sonar pr                   # Auto-detect the PR from the current branch
af sonar pr 42 --issues       # Full new-issues list
af sonar gate                 # Main-branch quality gate
af sonar prs                  # PRs SonarQube has analyzed
```

`af sonar pr` and `af sonar gate` exit non-zero when the gate status is `ERROR`, so they slot into CI and scripts.

### Jenkins

Read-only build visibility.

```bash
af jenkins jobs                          # List all jobs
af jenkins branches my-pipeline          # Per-branch build statuses
af jenkins build my-app/main             # Latest build info
af jenkins log my-app/main               # Latest build console output
af jenkins stages my-app/main            # Pipeline stage breakdown
af jenkins stage-log my-app/main "Test"  # Log for a specific stage
af jenkins queue                         # Show the build queue
```

### OpenSpec workflow

Helpers for the OpenSpec spec-driven change workflow.

```bash
af changes      # List all active OpenSpec changes
af todo         # Show every TODO from active changes, with progress bars
af watch        # Live-updating TODO dashboard (idle indicator after 60s)
```

A companion **VSCode extension** surfaces the same tasks in a dedicated panel — see [VSCode Extension](#vscode-extension).

### Local dev utilities

```bash
af npm upgrade                 # Upgrade all npm dependencies to latest (preserves range symbols)
af bun upgrade                 # Same, via Bun
af worktree new feature-x      # Create a git worktree (copies env files); --detach for detached HEAD
af worktree reset [name]       # Reset a worktree to HEAD
af versions reset              # Reset all vN version worktrees to HEAD
af versions push               # Force-push all vN version worktrees
af e2e [args...]               # Run E2E tests in a fresh Docker environment
af stop-hook                   # Run e2e only when relevant source files changed (Claude Code Stop hook)
```

The `af stop-hook` command is designed as a Claude Code **Stop hook**: it inspects the git diff and skips the (slow) E2E run when only ignored paths (e.g. `openspec/`) changed. Configure it via the `stopHook` block in `af.json`.

## VSCode Extension

For VSCode users, Artifex includes an extension that displays OpenSpec tasks in a dedicated panel (like the Problems panel), with progress badges and live refresh on `tasks.md` changes.

```bash
cd vscode-extension
npm install && npm run compile
# Press F5 in VSCode for an Extension Development Host, or `vsce package` to build a .vsix
```

The panel appears automatically in any workspace containing an `openspec/changes/` directory. See [vscode-extension/README.md](vscode-extension/README.md) for details.

## Releasing

Releases are automated and tag-driven. The package publishes as `@avantmedia/af` on the public npm registry, shipping TypeScript source that Bun executes natively (no build step).

1. On `master`, run the **`/release`** command. It picks the version bump, synthesizes curated notes in `releases/<tag>.md` from the OpenSpec changes that shipped, asks for approval, then bumps `package.json`, commits, tags `v<version>`, and pushes.
2. The `v*` tag push triggers `.github/workflows/release.yml`, which runs the CI gates and then `npm publish --provenance --access public` and creates the GitHub Release from the notes file.

`package.json`'s `version` is the source of truth — the workflow refuses to publish a tag whose value disagrees with it. To bump by hand: `bun run bump <patch|minor|major|x.y.z>` (`--dry-run` previews).

**One-time setup:** the workflow authenticates by [npm trusted publishing](https://docs.npmjs.com/trusted-publishers) — npm verifies the workflow's OIDC identity and issues a short-lived, publish-scoped credential, so there is no npm token in repository secrets to rotate or leak. On npmjs.com, under the package's **Settings → Trusted Publisher**, add a GitHub Actions publisher for `avantmedialtd/artifex` with workflow `release.yml` (no environment).

The `files` allowlist in `package.json` controls the published tarball; test files, OpenSpec artifacts, the VSCode extension, and release tooling are excluded.

## Development

```bash
git clone https://github.com/avantmedialtd/artifex.git
cd artifex
bun install
bun link

# Tests (always `bun run test`, never `bun test` — this project uses Vitest)
bun run test
bun run test:watch
bun run test:coverage

# Formatting & linting
bun run format          # Prettier: 4-space, 100-width, single quotes
bun run format:check
bun run lint            # OXLint
bun run spell:check     # CSpell
```

### Git hooks

A pre-push hook that runs lint, spell, and format checks:

```bash
printf '#!/bin/sh\nbun run lint && bun run spell:check && bun run format:check\n' > .git/hooks/pre-push && chmod +x .git/hooks/pre-push
```

### Adding a command

Each command is a self-contained handler in `commands/`, wired up in `router.ts`, with help text in `commands/help.ts` and colocated `*.test.ts` tests. See [CLAUDE.md](CLAUDE.md) for the architecture and contributor guidelines.

## Bug Reports and Feature Requests

- **Report bugs / request features:** [GitHub Issues](https://github.com/avantmedialtd/artifex/issues)

When reporting a bug, please include your OS and Node.js version, steps to reproduce, expected vs. actual behavior, and any error output.

## Contributing

Contributions are welcome — bug fixes, features, or docs.

1. Check existing [issues](https://github.com/avantmedialtd/artifex/issues) or open a new one
2. Fork and create a feature branch
3. Make your changes and add tests
4. Ensure `bun run test`, `bun run lint`, `bun run spell:check`, and `bun run format:check` pass
5. Commit and open a pull request

## License

MIT License. See [LICENSE](LICENSE) for details.

## Author

István Antal <istvan@antal.xyz>

## Links

- [GitHub Repository](https://github.com/avantmedialtd/artifex)
- [Issue Tracker](https://github.com/avantmedialtd/artifex/issues)
