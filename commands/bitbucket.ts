import type {
    BitbucketPullRequest,
    BitbucketPullRequestState,
    PullRequestSignals,
} from '../bitbucket/lib/types.ts';
import { checkStrictArgs, splitOptionToken, type StrictRule } from '../utils/cli-args.ts';
import { error } from '../utils/output.ts';
import { assertSingleSource, readProse, type ProseSource } from '../utils/text-input.ts';
import {
    filterCommentsByResolution,
    filterTasksByResolution,
    pullRequestQuery,
    resolutionFilterFromFlags,
} from '../bitbucket/lib/filters.ts';
import { groupSignalFailures, pullRequestChecks } from '../bitbucket/lib/signals.ts';
import { buildPullRequestUpdate } from '../bitbucket/lib/update.ts';
import { AtlassianHttpError } from '../atlassian/lib/request.ts';

interface BitbucketOptions {
    json?: boolean;
    workspace?: string;
    repo?: string;

    // PR create/update
    title?: string;
    description?: string;
    'description-file'?: string;
    from?: string;
    to?: string;
    reviewers?: string;
    /** `pr create`: open as a draft. `pr update`: move back to draft. Lists: only drafts. */
    draft?: boolean;
    /** `pr update`: mark ready for review. `pr list` / `pr mine`: only PRs that are not drafts. */
    ready?: boolean;

    // PR list filters
    state?: string;
    mine?: boolean;
    author?: string;
    /** `pr list` / `pr mine` / `pr get`: add the Builds and Conflicts of open PRs. */
    checks?: boolean;

    // PR merge
    strategy?: string;
    'close-source'?: boolean;

    // Pipeline filters
    status?: string;

    // Comments / tasks
    body?: string;
    'body-file'?: string;
    file?: string;
    line?: number;
    'reply-to'?: number;
    'on-comment'?: number;
    resolved?: boolean;
    unresolved?: boolean;

    // Pipelines
    branch?: string;
    commit?: string;
    custom?: string;
    var?: string[];
    follow?: boolean;
    /** `pipeline schedule create`: the 7-field cron pattern (UTC). */
    cron?: string;
    /** `pipeline schedule create`: `TYPE[:PATTERN]`, the pipeline to run when it is not custom. */
    selector?: string;

    // Members / repo list
    query?: string;
    role?: string;
    sort?: string;

    // Commits / source / diff
    include?: string[];
    exclude?: string[];
    limit?: number;
    ref?: string;
    recursive?: boolean;
    diff?: boolean;
    diffstat?: boolean;
    patch?: boolean;
    stat?: boolean;

    // PR reviewers
    pending?: boolean;

    // Repository downloads
    /** `downloads get`: keep the downloads whose name matches this pattern. */
    name?: string;
    /** `downloads get`: the directory to write into, or `-` for standard output. */
    out?: string;
    force?: boolean;
    /** `downloads upload`: the name one uploaded file gets. */
    as?: string;
}

const BOOLEAN_FLAGS = new Set([
    '--json',
    '--draft',
    '--ready',
    '--mine',
    '--checks',
    '--close-source',
    '--resolved',
    '--unresolved',
    '--follow',
    '--recursive',
    '--diff',
    '--diffstat',
    '--patch',
    '--stat',
    '--pending',
    '--force',
]);

const NUMBER_FLAGS = new Set(['--line', '--reply-to', '--on-comment', '--limit']);

const REPEATABLE_FLAGS = new Set(['--var', '--include', '--exclude']);

// Flag aliases normalized at parse time so the rest of the handler only sees
// canonical keys (`from`, `to`, ...). Last-write-wins between any canonical
// and any alias falls out of the generic `--key value` branch below.
const FLAG_ALIASES = new Map<string, string>([
    ['--source', '--from'],
    ['--src', '--from'],
    ['--destination', '--to'],
    ['--dest', '--to'],
]);

// The pull request commands that take prose reject unknown options and extra
// positional arguments, so a mistyped flag or an unquoted body fails instead of
// being ignored. Every action of `pr comment` and `pr task` is covered, and so
// are `pr ready` and `pr draft`, which stand for `pr update --ready` / `--draft`
// and accept only the global options. `maxPositionals` counts the arguments
// after `pr`; options are listed as typed, so `pr create` lists the branch
// aliases. Any other subcommand or action matches no rule and stays lenient.
const GLOBAL_OPTIONS = ['--json', '--workspace', '--repo'];
const BODY_PROSE = { inline: '--body', file: '--body-file' };
const DESCRIPTION_PROSE = { inline: '--description', file: '--description-file' };

function prRule(
    words: string,
    options: string[],
    maxPositionals: number,
    prose?: StrictRule['prose'],
): [string, StrictRule] {
    const command = `pr ${words}`;
    const rule: StrictRule = {
        command: `af bitbucket ${command}`,
        options: [...options, ...GLOBAL_OPTIONS],
        maxPositionals,
    };
    if (prose) rule.prose = prose;
    return [command, rule];
}

/** A strict rule for `pipeline schedule <action>`; `maxPositionals` counts from `schedule`. */
function scheduleRule(
    action: string,
    options: string[],
    maxPositionals: number,
): [string, StrictRule] {
    const command = `pipeline schedule ${action}`;
    return [
        command,
        {
            command: `af bitbucket ${command}`,
            options: [...options, ...GLOBAL_OPTIONS],
            maxPositionals,
        },
    ];
}

/** For the commands that take any number of names or files. */
const MANY_POSITIONALS = Number.MAX_SAFE_INTEGER;

/** The strict rule for `downloads <action>`, under both spellings of the subcommand. */
function downloadsRules(
    action: string,
    options: string[],
    maxPositionals: number,
): [string, StrictRule][] {
    const rule: StrictRule = {
        command: `af bitbucket downloads ${action}`,
        options: [...options, ...GLOBAL_OPTIONS],
        maxPositionals,
    };
    return [
        [`downloads ${action}`, rule],
        [`download ${action}`, rule],
    ];
}

const STRICT_RULES = new Map<string, StrictRule>([
    prRule(
        'create',
        [
            '--title',
            '--description',
            '--description-file',
            '--from',
            '--source',
            '--src',
            '--to',
            '--destination',
            '--dest',
            '--reviewers',
            '--draft',
        ],
        1,
        DESCRIPTION_PROSE,
    ),
    prRule(
        'update',
        ['--title', '--description', '--description-file', '--reviewers', '--ready', '--draft'],
        2,
        DESCRIPTION_PROSE,
    ),
    prRule('ready', [], 2),
    prRule('draft', [], 2),
    prRule('comment list', ['--resolved', '--unresolved'], 3),
    prRule(
        'comment add',
        ['--body', '--body-file', '--file', '--line', '--reply-to'],
        3,
        BODY_PROSE,
    ),
    prRule('comment update', ['--body', '--body-file'], 4, BODY_PROSE),
    prRule('comment get', [], 4),
    prRule('comment delete', [], 4),
    prRule('comment resolve', [], 4),
    prRule('comment reopen', [], 4),
    prRule('task list', ['--resolved', '--unresolved'], 3),
    prRule('task add', ['--body', '--body-file', '--on-comment'], 3, BODY_PROSE),
    prRule('task update', ['--body', '--body-file', '--resolved', '--unresolved'], 4, BODY_PROSE),
    prRule('task delete', [], 4),
    scheduleRule('list', [], 2),
    scheduleRule('create', ['--branch', '--cron', '--custom', '--selector'], 2),
    scheduleRule('delete', [], 3),
    scheduleRule('enable', [], 3),
    scheduleRule('disable', [], 3),
    ...downloadsRules('list', [], 1),
    ...downloadsRules('get', ['--name', '--out', '--force'], MANY_POSITIONALS),
    ...downloadsRules('upload', ['--as'], MANY_POSITIONALS),
    ...downloadsRules('delete', [], MANY_POSITIONALS),
]);

/** The strict rule for `<subcommand> <args…>`, or undefined when the command is lenient. */
function findStrictRule(subcommand: string, args: string[]): StrictRule | undefined {
    if (subcommand === 'downloads' || subcommand === 'download') {
        return STRICT_RULES.get(`${subcommand} ${args[0]}`);
    }
    if (subcommand === 'pipeline') {
        if (args[0] !== 'schedule') return undefined;
        return STRICT_RULES.get(['pipeline', ...args.slice(0, 2)].join(' '));
    }
    if (subcommand !== 'pr') return undefined;
    const nested = args[0] === 'comment' || args[0] === 'task';
    return STRICT_RULES.get(['pr', ...args.slice(0, nested ? 2 : 1)].join(' '));
}

/**
 * Parses argv into the subcommand, its positional arguments and the options.
 * `--name=value` is split at the first `=` (the value may be empty or contain
 * `=`) before the alias lookup; a boolean flag written with `=` is an error.
 * The pull request prose commands are then checked against `STRICT_RULES`.
 */
export function parseArgs(argv: string[]): {
    subcommand: string;
    args: string[];
    options: BitbucketOptions;
} {
    const args: string[] = [];
    const options: BitbucketOptions = {};
    // Option names as typed (before alias normalization, without `=value`),
    // for the strict check.
    const typedOptions: string[] = [];
    // The last argument when it is an option that needs a value. Reported
    // after the strict check: on a strict command a trailing `--resolve` is an
    // unknown option (with a suggestion), not an option missing its value.
    let missingValue: string | undefined;

    let i = 0;
    while (i < argv.length) {
        const token = splitOptionToken(argv[i]);
        if (token) {
            const typed = token.flag;
            typedOptions.push(typed);
            const flag = FLAG_ALIASES.get(typed) ?? typed;
            const key = flag.slice(2);
            if (BOOLEAN_FLAGS.has(flag)) {
                if (token.inlineValue !== undefined) {
                    throw new Error(`Option ${typed} does not take a value`);
                }
                (options as Record<string, boolean>)[key] = true;
            } else {
                const value = token.inlineValue ?? argv[++i];
                if (value === undefined) {
                    // Only the last argument can lack a value, so the loop ends here.
                    missingValue = typed;
                    break;
                }
                if (REPEATABLE_FLAGS.has(flag)) {
                    const rec = options as Record<string, string[] | undefined>;
                    (rec[key] ??= []).push(value);
                } else if (NUMBER_FLAGS.has(flag)) {
                    (options as Record<string, number>)[key] = parseInt(value, 10);
                } else {
                    (options as Record<string, string>)[key] = value;
                }
            }
        } else {
            args.push(argv[i]);
        }
        i++;
    }

    const subcommand = args[0] ?? '';
    const subArgs = args.slice(1);
    const rule = findStrictRule(subcommand, subArgs);
    if (rule) checkStrictArgs(rule, typedOptions, subArgs);
    if (missingValue !== undefined) throw new Error(`Option ${missingValue} requires a value`);
    return { subcommand, args: subArgs, options };
}

/** Prints the full `af bitbucket` reference (also shown for `af bb` and `af help bb`). */
export function showBitbucketHelp(): void {
    console.log(`
Bitbucket CLI - Manage Bitbucket Cloud pull requests, comments, tasks, pipelines,
and inspect repos, refs, commits, and source (read-only)

USAGE:
  af bitbucket <subcommand> [args] [options]
  af bb <subcommand> [args] [options]              (alias)

PULL REQUESTS:
  pr list [--state OPEN|MERGED|DECLINED|SUPERSEDED|ALL] [--mine | --author Q]
          [--draft | --ready] [--checks]
  pr mine [--state OPEN|MERGED|DECLINED|SUPERSEDED|ALL] [--limit N]
          [--draft | --ready] [--checks]
                                                    My authored PRs across all my workspaces
                                                    (--workspace W narrows; use --limit with ALL)
  pr get <id> [--checks]
  pr diff <id>
  pr create --title T [--from B] [--to B]
            [--description TEXT / --description-file <path|->]
            [--reviewers a,b] [--draft]
            (--from also accepts --source, --src; --to also accepts --destination, --dest)
  pr update <id> [--title T] [--description TEXT / --description-file <path|->]
                 [--reviewers a,b] [--ready | --draft]
  pr ready <id>                                     Mark a draft ready for review
  pr draft <id>                                     Move an open PR back to draft
  pr approve <id>           pr unapprove <id>
  pr request-changes <id>
  pr merge <id> [--strategy merge_commit|squash|fast_forward] [--close-source]
  pr decline <id>
  pr activity <id> [--limit N]                     Chronological activity feed
  pr status <id>                                    Build/commit statuses (gate view)
  pr reviewers <id> [--pending]                     Reviewers + approval state

  The pr list and pr mine tables show Review (✓ approvals, ✗ changes requested,
  ○ pending reviewers) and open Tasks, at no extra request cost.
  --checks adds Builds (head commit) and Conflicts for open PRs, at about three
  requests per listed open PR (more when a PR has many build statuses). It is
  informational only and never changes the exit code. It has no effect with --json
  on the lists.
  pr get <id> --checks reads the same for one PR, in about four requests in all. It
  also lists the conflicting paths, and with --json adds them as a checks member
  (null when the PR is not open).

  Drafts show as OPEN (draft). --draft and --ready filter the lists to drafts, or
  to PRs that are not drafts. Reviewers on a draft are not notified until it is
  marked ready, and a draft cannot be merged: run pr ready <id> first.

  pr update --reviewers replaces the whole reviewer list; --reviewers "" clears it.

PR COMMENTS:
  pr comment list <pr-id> [--resolved | --unresolved]
  pr comment get <pr-id> <comment-id>
  pr comment add <pr-id> --body TEXT / --body-file <path|->
                         [--file PATH --line N]
                         [--reply-to COMMENT-ID]
  pr comment update <pr-id> <comment-id> --body TEXT / --body-file <path|->
  pr comment delete <pr-id> <comment-id>
  pr comment resolve <pr-id> <comment-id>          Resolve a comment thread
  pr comment reopen <pr-id> <comment-id>           Reopen a resolved thread

PR TASKS:
  pr task list <pr-id> [--resolved | --unresolved]
  pr task add <pr-id> --body TEXT / --body-file <path|-> [--on-comment COMMENT-ID]
  pr task update <pr-id> <task-id> [--body TEXT / --body-file <path|->]
                 [--resolved | --unresolved]
  pr task delete <pr-id> <task-id>

  Comment and task bodies and PR descriptions are sent as typed; Bitbucket renders
  them as markdown. --body-file and --description-file take a file path, or - to
  read the text from standard input (see MULTI-LINE TEXT).

PIPELINES:
  pipeline list [--branch B] [--status PENDING|IN_PROGRESS|SUCCESSFUL|FAILED|...]
  pipeline get <uuid|build-number>
  pipeline trigger [--branch B] [--commit SHA] [--custom NAME] [--var k=v]
  pipeline stop <uuid>
  pipeline steps <uuid>
  pipeline logs <pipeline-uuid> <step-uuid> [--follow]
  pipeline schedule list
  pipeline schedule create --branch B --cron "<7-field pattern>"
                           (--custom NAME | --selector TYPE[:PATTERN])
  pipeline schedule delete <schedule-uuid>
  pipeline schedule enable <schedule-uuid>         pipeline schedule disable <schedule-uuid>
    The cron pattern has 7 fields (seconds minutes hours day-of-month month
    day-of-week year) and runs in UTC: "0 0 2 * * ? *" is 02:00 UTC every day.
    A schedule's pattern and target cannot be changed: delete it and create a new one.

REPOSITORY DOWNLOADS (files attached to the repository, outside git):
  downloads list
  downloads get [<name>...] [--name PATTERN] [--out <dir|->] [--force]
  downloads upload <file>... [--as NAME]           Replaces a download of the same name
  downloads delete <name>...
    get without a name fetches every download, into a new folder in the OS temp
    directory unless --out is given. In --name, * is any run and ? one character.
    Needs a workspace on a Standard or Premium plan.

REPOSITORY & REFS (read-only):
  whoami                                            Show the authenticated account
  repo list [--query Q] [--role R] [--sort S]       List workspace repositories
  repo get                                          Show the resolved repository
  branch list [--query Q] [--sort S]   branch get <name>
  tag list [--query Q] [--sort S]      tag get <name>

COMMITS & SOURCE (read-only):
  commit list [--branch B] [--include REF] [--exclude REF] [--limit N]
  commit get <sha> [--diff | --diffstat | --patch]
  src read <path> [--ref REF]                       Raw file content at a ref
  src ls [path] [--ref REF] [--recursive]           Browse a directory at a ref
  diff <spec> [--stat]                              Diff a revspec, e.g. main..feature

MEMBERS:
  members [--query Q]                                Look up account IDs

OPTIONS:
  --workspace W   Override resolved workspace
  --repo R        Override resolved repository
  --json          Emit raw JSON instead of human-formatted output

  Options that take a value also accept --name=value. pr create, pr update,
  pr ready, pr draft, pr comment and pr task reject options they do not know and
  extra arguments.

MULTI-LINE TEXT:
  Inside "double" or 'single' quotes, \\n stays a backslash and an n; it is never
  a newline. Double quotes also run \`commands\` and expand $VARS. For multi-line
  text, use a -file flag: pass a path, or - and a quoted heredoc (keep AF_BODY
  at the start of its line):

af bb pr comment add 42 --body-file - <<'AF_BODY'
## Summary

- First point
AF_BODY

EXAMPLES:
  af bb pr list --state OPEN
  af bb pr mine
  af bb pr mine --state ALL --limit 20
  af bb pr mine --checks
  af bb pr get 42 --checks
  af bb pr create --title "Fix bug" --reviewers a:abc123,b:def456
  af bb pr update 42 --description-file final.md --ready
  af bb pr comment add 42 --body "Looks good" --reply-to 100
  af bb pr task add 42 --body "Rename this" --on-comment 100
  af bb pr task update 42 7 --resolved
  af bb pipeline trigger --branch main --custom nightly --var FOO=bar
  af bb pipeline logs {uuid} {step-uuid} --follow
  af bb pipeline schedule create --branch main --custom nightly --cron "0 0 2 * * ? *"
  af bb whoami
  af bb repo list --sort -updated_on
  af bb commit list --branch main --limit 5
  af bb src read README.md --ref main
  af bb diff main..feature/x --stat
  af bb pr status 42
`);
}

// Comment and task bodies and PR descriptions are prose: inline, from a file,
// or from stdin with `-`, resolved by `readProse` only after every argument
// check and before any request. The text is sent as typed (Bitbucket renders
// markdown). A body is required to be non-empty; a description may be `""`.

function bodySource(opts: BitbucketOptions): ProseSource {
    return {
        flag: '--body',
        value: opts.body,
        fileFlag: '--body-file',
        file: opts['body-file'],
    };
}

function descriptionSource(opts: BitbucketOptions): ProseSource {
    return {
        flag: '--description',
        value: opts.description,
        fileFlag: '--description-file',
        file: opts['description-file'],
    };
}

/**
 * `--reviewers a,b` as account ids. Only an absent flag means "no reviewer
 * change": an empty value (`--reviewers ""`) is an empty list, which clears the
 * reviewers on `pr update` and adds none on `pr create`.
 */
function parseReviewers(flag: string | undefined): string[] | undefined {
    if (flag === undefined) return undefined;
    return flag
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
}

function parseVars(flags: string[] | undefined): { key: string; value: string }[] | undefined {
    if (!flags?.length) return undefined;
    return flags.map(kv => {
        const idx = kv.indexOf('=');
        if (idx < 0) throw new Error(`--var requires KEY=VALUE format, got: ${kv}`);
        return { key: kv.slice(0, idx), value: kv.slice(idx + 1) };
    });
}

function requireArg(value: string | undefined, name: string): string {
    if (value === undefined || value === '') {
        throw new Error(`${name} required`);
    }
    return value;
}

function requireIdArg(value: string | undefined, name: string): number {
    const v = requireArg(value, name);
    const n = parseInt(v, 10);
    if (Number.isNaN(n)) throw new Error(`${name} must be a number`);
    return n;
}

/** Reject a `--limit` that parsed to NaN/≤0, which would otherwise silently
 *  disable the page cap and drain the full history. */
function checkLimit(options: BitbucketOptions): void {
    if (options.limit !== undefined && (!Number.isFinite(options.limit) || options.limit <= 0)) {
        throw new Error('--limit must be a positive integer');
    }
}

/** `pr update`, `pr list` and `pr mine` reject `--ready` together with `--draft`. */
function checkReadyDraft(options: BitbucketOptions): void {
    if (options.ready && options.draft) {
        throw new Error('--ready and --draft are mutually exclusive');
    }
}

/**
 * `pr update` needs at least one change flag. Without one it used to send an
 * empty PUT, which could clear the reviewers (design D8).
 */
function checkUpdateChange(options: BitbucketOptions): void {
    const changed =
        options.title !== undefined ||
        options.description !== undefined ||
        options['description-file'] !== undefined ||
        options.reviewers !== undefined ||
        options.ready === true ||
        options.draft === true;
    if (!changed) {
        throw new Error(
            'pr update needs at least one of --title, --description, --description-file, ' +
                '--reviewers, --ready or --draft',
        );
    }
}

/**
 * The draft state that `--draft` (`true`) or `--ready` (`false`) asks for: the
 * filter of `pr list` and `pr mine`, and the change of `pr update`.
 */
function draftState(options: BitbucketOptions): boolean | undefined {
    if (options.draft) return true;
    if (options.ready) return false;
    return undefined;
}

const PR_STATES = new Set(['OPEN', 'MERGED', 'DECLINED', 'SUPERSEDED', 'ALL']);

/** Normalize `--state` for `pr list` / `pr mine` (default OPEN); throws on an unknown state. */
function parsePrState(options: BitbucketOptions): BitbucketPullRequestState | 'ALL' {
    const state = (options.state ?? 'OPEN').toUpperCase();
    if (!PR_STATES.has(state)) throw new Error(`invalid --state ${state}`);
    return state as BitbucketPullRequestState | 'ALL';
}

const TERMINAL_STEP_STATES = new Set(['SUCCESSFUL', 'FAILED', 'STOPPED', 'ERROR']);

export async function handleBitbucket(args: string[]): Promise<number> {
    if (args.includes('--help') || args.includes('-h')) {
        showBitbucketHelp();
        return 0;
    }

    let parsed: ReturnType<typeof parseArgs>;
    try {
        parsed = parseArgs(args);
    } catch (err) {
        error(`Error: ${err instanceof Error ? err.message : String(err)}`);
        return 1;
    }

    const { subcommand, args: subArgs, options } = parsed;
    const json = options.json ?? false;

    if (!subcommand || subcommand === 'help') {
        showBitbucketHelp();
        return 0;
    }

    const client = await import('../bitbucket/lib/client.ts');
    const fmt = await import('../bitbucket/lib/formatters.ts');
    const { resolveTarget } = await import('../bitbucket/lib/config.ts');

    const target = (() => {
        try {
            return resolveTarget({ workspace: options.workspace, repo: options.repo });
        } catch (err) {
            return err instanceof Error ? err : new Error(String(err));
        }
    })();
    const ws = target instanceof Error ? '' : target.workspace;
    const repo = target instanceof Error ? '' : target.repo;

    function ensureTarget(): boolean {
        if (target instanceof Error) {
            error(`Error: ${target.message}`);
            return false;
        }
        return true;
    }

    try {
        switch (subcommand) {
            case 'pr':
                return await handlePr(subArgs, options, json, ensureTarget, ws, repo, client, fmt);
            case 'pipeline':
                return await handlePipeline(
                    subArgs,
                    options,
                    json,
                    ensureTarget,
                    ws,
                    repo,
                    client,
                    fmt,
                );
            case 'downloads':
            case 'download':
                return await handleDownloads(
                    subArgs,
                    options,
                    json,
                    ensureTarget,
                    ws,
                    repo,
                    client,
                    fmt,
                );
            case 'whoami': {
                const account = await client.getCurrentUser();
                fmt.output(json ? account : fmt.formatAccount(account), false);
                return 0;
            }
            case 'repo':
                return await handleRepo(subArgs, options, json, client, fmt);
            case 'branch':
                return await handleBranch(
                    subArgs,
                    options,
                    json,
                    ensureTarget,
                    ws,
                    repo,
                    client,
                    fmt,
                );
            case 'tag':
                return await handleTag(subArgs, options, json, ensureTarget, ws, repo, client, fmt);
            case 'commit':
                return await handleCommit(
                    subArgs,
                    options,
                    json,
                    ensureTarget,
                    ws,
                    repo,
                    client,
                    fmt,
                );
            case 'src':
                return await handleSrc(subArgs, options, json, ensureTarget, ws, repo, client, fmt);
            case 'diff':
                return await handleDiff(
                    subArgs,
                    options,
                    json,
                    ensureTarget,
                    ws,
                    repo,
                    client,
                    fmt,
                );
            case 'members': {
                if (target instanceof Error) {
                    error(`Error: ${target.message}`);
                    return 1;
                }
                const members = await client.listMembers(ws, { query: options.query });
                fmt.output(json ? members : fmt.formatMembers(members), false);
                return 0;
            }
            default:
                error(`Error: Unknown subcommand: ${subcommand}`);
                console.error("Run 'af bitbucket --help' for available subcommands.");
                return 1;
        }
    } catch (err) {
        error(`Error: ${err instanceof Error ? err.message : String(err)}`);
        return 1;
    }
}

type ClientModule = typeof import('../bitbucket/lib/client.ts');
type FmtModule = typeof import('../bitbucket/lib/formatters.ts');

async function handlePr(
    args: string[],
    options: BitbucketOptions,
    json: boolean,
    ensureTarget: () => boolean,
    ws: string,
    repo: string,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    const action = args[0];
    if (!action) {
        error('Error: pr requires a subcommand (list, get, create, update, ...)');
        return 1;
    }

    if (action === 'comment')
        return await handleComment(
            args.slice(1),
            options,
            json,
            ensureTarget,
            ws,
            repo,
            client,
            fmt,
        );
    if (action === 'task')
        return await handleTask(args.slice(1), options, json, ensureTarget, ws, repo, client, fmt);
    // Workspace-wide: needs no repository, so it routes before target resolution.
    if (action === 'mine') return await handlePrMine(options, json, client, fmt);

    if (!ensureTarget()) return 1;

    switch (action) {
        case 'list': {
            checkReadyDraft(options);
            const state = parsePrState(options);
            const q = pullRequestQuery({ author: options.author, draft: draftState(options) });
            const prs = await client.listPullRequests(ws, repo, { state, q });
            let filtered = prs;
            if (options.mine) {
                const { bbRequest } = await import('../bitbucket/lib/request.ts');
                const user = await bbRequest<{ account_id: string }>(
                    'https://api.bitbucket.org/2.0/user',
                );
                filtered = prs.filter(p => p.author.account_id === user.account_id);
            }
            await outputPullRequests(
                filtered,
                options,
                json,
                client,
                fmt,
                fmt.formatPullRequestList,
            );
            return 0;
        }
        case 'get': {
            const id = requireIdArg(args[1], 'pr id');
            const pr = await client.getPullRequest(ws, repo, id);
            if (!options.checks) {
                fmt.output(json ? pr : fmt.formatPullRequest(pr), false);
                return 0;
            }
            // Informational, as in the lists: a signal that could not be fetched is
            // a warning on stderr, and the exit code stays 0 whatever they say.
            const [signals = null] = await client.listPullRequestSignals([pr]);
            fmt.output(
                json
                    ? { ...pr, checks: pullRequestChecks(pr, signals) }
                    : fmt.formatPullRequest(pr, signals),
                false,
            );
            for (const line of groupSignalFailures([signals])) console.error(line);
            return 0;
        }
        case 'diff': {
            const id = requireIdArg(args[1], 'pr id');
            const diff = await client.getPullRequestDiff(ws, repo, id);
            console.log(diff);
            return 0;
        }
        case 'create': {
            const title = requireArg(options.title, '--title');
            const descriptionInput = descriptionSource(options);
            assertSingleSource(descriptionInput);
            let source = options.from;
            if (!source) source = client.getCurrentBranch() ?? undefined;
            if (!source) {
                error('Error: --from required (could not detect current branch)');
                return 1;
            }
            // Read the description after the argument checks, before the main
            // branch lookup below, so a bad input sends no request at all.
            const description = readProse(descriptionInput);
            let destination = options.to;
            if (!destination) {
                const repoInfo = await client.getRepository(ws, repo);
                destination = repoInfo.mainbranch?.name;
            }
            const pr = await client.createPullRequest(ws, repo, {
                title,
                source,
                destination,
                description,
                reviewerAccountIds: parseReviewers(options.reviewers),
                draft: options.draft,
            });
            fmt.output(json ? pr : fmt.formatPullRequest(pr), false);
            return 0;
        }
        case 'update': {
            const id = requireIdArg(args[1], 'pr id');
            return await updatePr(id, options, json, ws, repo, client, fmt);
        }
        case 'ready':
        case 'draft': {
            // Aliases of `pr update <id> --ready` / `--draft`. Their strict rules
            // accept only the global options, so no other change is present.
            const id = requireIdArg(args[1], 'pr id');
            const preset = action === 'ready' ? { ready: true } : { draft: true };
            return await updatePr(id, { ...options, ...preset }, json, ws, repo, client, fmt);
        }
        case 'approve': {
            const id = requireIdArg(args[1], 'pr id');
            const result = await client.approvePullRequest(ws, repo, id);
            if (json) fmt.output(result, true);
            else console.log(`Approved PR #${id}`);
            return 0;
        }
        case 'unapprove': {
            const id = requireIdArg(args[1], 'pr id');
            await client.unapprovePullRequest(ws, repo, id);
            if (!json) console.log(`Unapproved PR #${id}`);
            return 0;
        }
        case 'request-changes': {
            const id = requireIdArg(args[1], 'pr id');
            const result = await client.requestChangesPullRequest(ws, repo, id);
            if (json) fmt.output(result, true);
            else console.log(`Requested changes on PR #${id}`);
            return 0;
        }
        case 'merge': {
            const id = requireIdArg(args[1], 'pr id');
            const validStrats = new Set(['merge_commit', 'squash', 'fast_forward']);
            const strategy = options.strategy;
            if (strategy && !validStrats.has(strategy)) {
                error(`Error: invalid --strategy ${strategy}`);
                return 1;
            }
            let pr: BitbucketPullRequest;
            try {
                pr = await client.mergePullRequest(ws, repo, id, {
                    strategy: strategy as 'merge_commit' | 'squash' | 'fast_forward' | undefined,
                    closeSource: options['close-source'],
                });
            } catch (err) {
                // Design D11: only a failed merge costs the extra GET, and the
                // pull request's `draft` field decides, not Bitbucket's wording.
                if (err instanceof AtlassianHttpError && (await isDraft(client, ws, repo, id))) {
                    error(`Error: ${err.message}`);
                    error(
                        `Error: PR #${id} is a draft and cannot be merged. ` +
                            `Mark it ready first: af bb pr ready ${id}`,
                    );
                    return 1;
                }
                throw err;
            }
            fmt.output(json ? pr : fmt.formatPullRequest(pr), false);
            return 0;
        }
        case 'decline': {
            const id = requireIdArg(args[1], 'pr id');
            const pr = await client.declinePullRequest(ws, repo, id);
            fmt.output(json ? pr : fmt.formatPullRequest(pr), false);
            return 0;
        }
        case 'activity': {
            const id = requireIdArg(args[1], 'pr id');
            checkLimit(options);
            const activity = await client.listPullRequestActivity(ws, repo, id, {
                limit: options.limit,
            });
            fmt.output(json ? activity : fmt.formatActivity(activity), false);
            return 0;
        }
        case 'status': {
            // Informational: always exits 0 even when a status is FAILED.
            const id = requireIdArg(args[1], 'pr id');
            const statuses = await client.listPullRequestStatuses(ws, repo, id);
            fmt.output(json ? statuses : fmt.formatStatusList(statuses), false);
            return 0;
        }
        case 'reviewers': {
            const id = requireIdArg(args[1], 'pr id');
            const pr = await client.getPullRequest(ws, repo, id);
            const participants = pr.participants ?? [];
            fmt.output(
                json ? participants : fmt.formatReviewers(participants, options.pending),
                false,
            );
            return 0;
        }
        default:
            error(`Error: Unknown pr subcommand: ${action}`);
            return 1;
    }
}

/**
 * Printed after Bitbucket's message when it rejects the reviewers of an update
 * with HTTP 400. Every update resends the current reviewers (see `update.ts`),
 * and a list with an inactive user is rejected (design Risks).
 */
const REVIEWERS_HINT =
    'Error: without --reviewers, an update resends the current reviewers, and Bitbucket ' +
    'rejects the list when one of them is no longer active. Pass --reviewers to pr update ' +
    'with the reviewers to keep, or remove the inactive reviewer in Bitbucket.';

/**
 * `pr update`, and `pr ready` / `pr draft` with `ready` or `draft` preset
 * (design D2). The argument checks run first and the description is read next,
 * both before any request. The pull request is then fetched. Nothing is sent
 * when it is not open (an error) or when only `--ready` / `--draft` was given
 * and it is already in that state (a notice). Otherwise the body built by
 * `buildPullRequestUpdate` is PUT.
 */
async function updatePr(
    id: number,
    options: BitbucketOptions,
    json: boolean,
    ws: string,
    repo: string,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    checkReadyDraft(options);
    checkUpdateChange(options);
    // `--description ""` is sent as is, which clears the description.
    const description = readProse(descriptionSource(options));

    const current = await client.getPullRequest(ws, repo, id);
    if (current.state !== 'OPEN') {
        error(
            `Error: pull request ${id} is ${current.state}; only open pull requests can be updated`,
        );
        return 1;
    }

    const update = buildPullRequestUpdate(current, {
        title: options.title,
        description,
        reviewerAccountIds: parseReviewers(options.reviewers),
        draft: draftState(options),
    });
    if (update.kind === 'noop') {
        const notice =
            update.state === 'ready'
                ? `Pull request ${id} is already ready for review`
                : `Pull request ${id} is already a draft`;
        // With --json the notice goes to stderr, so stdout stays parseable.
        if (json) {
            console.error(notice);
            fmt.output(current, false);
        } else {
            console.log(notice);
        }
        return 0;
    }

    let pr: BitbucketPullRequest;
    try {
        pr = await client.updatePullRequest(ws, repo, id, update.body);
    } catch (err) {
        if (
            err instanceof AtlassianHttpError &&
            err.status === 400 &&
            /reviewer/i.test(err.message)
        ) {
            error(`Error: ${err.message}`);
            error(REVIEWERS_HINT);
            return 1;
        }
        throw err;
    }
    fmt.output(json ? pr : fmt.formatPullRequest(pr), false);
    return 0;
}

/**
 * Whether the pull request is a draft, asked only after a merge failed. `false`
 * when it cannot be fetched, so the merge error is then reported as it was.
 */
async function isDraft(
    client: ClientModule,
    ws: string,
    repo: string,
    id: number,
): Promise<boolean> {
    try {
        return Boolean((await client.getPullRequest(ws, repo, id)).draft);
    } catch {
        return false;
    }
}

/**
 * `pr mine`: the caller's authored PRs across every workspace they belong to.
 * Only an explicit `--workspace` narrows the search — `af.json` and the git
 * remote are repo-context signals and are deliberately ignored here.
 */
async function handlePrMine(
    options: BitbucketOptions,
    json: boolean,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    checkReadyDraft(options);
    const state = parsePrState(options);
    checkLimit(options);
    const { pullRequests, skipped } = await client.listMyPullRequests({
        workspace: options.workspace,
        state,
        q: pullRequestQuery({ draft: draftState(options) }),
        limit: options.limit,
    });
    // stderr, not `warn()` (which writes stdout), so `--json` output stays parseable.
    for (const s of skipped) {
        console.error(
            `Warning: skipped workspace "${s.workspace}" (HTTP ${s.status}): ${s.message}`,
        );
    }
    await outputPullRequests(pullRequests, options, json, client, fmt, fmt.formatMyPullRequestList);
    return 0;
}

const CHECKS_JSON_NOTICE =
    "Note: --checks has no effect with --json (for build statuses use 'af bb pr status <id> --json')";

/**
 * Print the pull requests of `pr list` / `pr mine`. With `--checks`, the merge
 * signals of exactly these (displayed) pull requests are fetched and rendered,
 * and signals that could not be fetched are reported afterwards as grouped
 * warnings. Signals are informational: nothing here affects the exit code.
 * `--json` stays the raw array, so there `--checks` only earns a notice.
 */
async function outputPullRequests(
    prs: BitbucketPullRequest[],
    options: BitbucketOptions,
    json: boolean,
    client: ClientModule,
    fmt: FmtModule,
    format: (prs: BitbucketPullRequest[], signals?: (PullRequestSignals | null)[]) => string,
): Promise<void> {
    // stderr, not `warn()` (which writes stdout), so `--json` output stays parseable.
    if (json) {
        if (options.checks) console.error(CHECKS_JSON_NOTICE);
        fmt.output(prs, false);
        return;
    }
    if (!options.checks) {
        fmt.output(format(prs), false);
        return;
    }
    const signals = await client.listPullRequestSignals(prs);
    fmt.output(format(prs, signals), false);
    for (const line of groupSignalFailures(signals)) console.error(line);
}

async function handleComment(
    args: string[],
    options: BitbucketOptions,
    json: boolean,
    ensureTarget: () => boolean,
    ws: string,
    repo: string,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    if (!ensureTarget()) return 1;

    const action = args[0];
    switch (action) {
        case 'list': {
            const prId = requireIdArg(args[1], 'pr id');
            if (options.resolved && options.unresolved) {
                error('Error: --resolved and --unresolved are mutually exclusive');
                return 1;
            }
            const filter = resolutionFilterFromFlags(options.resolved, options.unresolved);
            const comments = filterCommentsByResolution(
                await client.listComments(ws, repo, prId),
                filter,
            );
            fmt.output(json ? comments : fmt.formatCommentList(comments), false);
            return 0;
        }
        case 'get': {
            const prId = requireIdArg(args[1], 'pr id');
            const cid = requireIdArg(args[2], 'comment id');
            const c = await client.getComment(ws, repo, prId, cid);
            fmt.output(json ? c : fmt.formatCommentList([c]), false);
            return 0;
        }
        case 'add': {
            const prId = requireIdArg(args[1], 'pr id');
            const bodyInput = bodySource(options);
            assertSingleSource(bodyInput);
            const inlineFile = options.file;
            const inlineLine = options.line;
            if (
                (inlineFile && inlineLine === undefined) ||
                (!inlineFile && inlineLine !== undefined)
            ) {
                error('Error: --file and --line must be supplied together');
                return 1;
            }
            // Read the body only after the argument checks above. Without a
            // body flag nothing is read and `readProse` returns undefined.
            const body = readProse(bodyInput, { required: true });
            if (body === undefined) {
                error('Error: --body or --body-file required');
                return 1;
            }
            const c = await client.addComment(ws, repo, prId, {
                body,
                inline: inlineFile ? { path: inlineFile, to: inlineLine } : undefined,
                parentId: options['reply-to'],
            });
            fmt.output(json ? c : fmt.formatCommentList([c]), false);
            return 0;
        }
        case 'update': {
            const prId = requireIdArg(args[1], 'pr id');
            const cid = requireIdArg(args[2], 'comment id');
            const body = readProse(bodySource(options), { required: true });
            if (body === undefined) {
                error('Error: --body or --body-file required');
                return 1;
            }
            const c = await client.updateComment(ws, repo, prId, cid, body);
            fmt.output(json ? c : fmt.formatCommentList([c]), false);
            return 0;
        }
        case 'delete': {
            const prId = requireIdArg(args[1], 'pr id');
            const cid = requireIdArg(args[2], 'comment id');
            await client.deleteComment(ws, repo, prId, cid);
            if (!json) console.log(`Deleted comment #${cid}`);
            return 0;
        }
        case 'resolve': {
            const prId = requireIdArg(args[1], 'pr id');
            const cid = requireIdArg(args[2], 'comment id');
            const result = await client.resolveComment(ws, repo, prId, cid);
            if (json) fmt.output(result, true);
            else console.log(`Resolved comment #${cid}`);
            return 0;
        }
        case 'reopen': {
            const prId = requireIdArg(args[1], 'pr id');
            const cid = requireIdArg(args[2], 'comment id');
            const result = await client.reopenComment(ws, repo, prId, cid);
            if (json) fmt.output(result, true);
            else console.log(`Reopened comment #${cid}`);
            return 0;
        }
        default:
            error(`Error: Unknown comment subcommand: ${action}`);
            return 1;
    }
}

async function handleTask(
    args: string[],
    options: BitbucketOptions,
    json: boolean,
    ensureTarget: () => boolean,
    ws: string,
    repo: string,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    if (!ensureTarget()) return 1;

    const action = args[0];
    switch (action) {
        case 'list': {
            const prId = requireIdArg(args[1], 'pr id');
            if (options.resolved && options.unresolved) {
                error('Error: --resolved and --unresolved are mutually exclusive');
                return 1;
            }
            const filter = resolutionFilterFromFlags(options.resolved, options.unresolved);
            const tasks = filterTasksByResolution(await client.listTasks(ws, repo, prId), filter);
            fmt.output(json ? tasks : fmt.formatTaskList(tasks), false);
            return 0;
        }
        case 'add': {
            const prId = requireIdArg(args[1], 'pr id');
            const body = readProse(bodySource(options), { required: true });
            if (body === undefined) {
                error('Error: --body or --body-file required');
                return 1;
            }
            const t = await client.addTask(ws, repo, prId, {
                body,
                onCommentId: options['on-comment'],
            });
            fmt.output(json ? t : fmt.formatTaskList([t]), false);
            return 0;
        }
        case 'update': {
            const prId = requireIdArg(args[1], 'pr id');
            const tid = requireIdArg(args[2], 'task id');
            if (options.resolved && options.unresolved) {
                error('Error: --resolved and --unresolved are mutually exclusive');
                return 1;
            }
            // No body flag means "leave the body alone": `readProse` then
            // returns undefined, while an empty inline `--body ""` is an error.
            const body = readProse(bodySource(options), { required: true });
            const state = options.resolved
                ? 'RESOLVED'
                : options.unresolved
                  ? 'UNRESOLVED'
                  : undefined;
            if (body === undefined && state === undefined) {
                error('Error: provide --body / --body-file or --resolved / --unresolved');
                return 1;
            }
            const t = await client.updateTask(ws, repo, prId, tid, { body, state });
            fmt.output(json ? t : fmt.formatTaskList([t]), false);
            return 0;
        }
        case 'delete': {
            const prId = requireIdArg(args[1], 'pr id');
            const tid = requireIdArg(args[2], 'task id');
            await client.deleteTask(ws, repo, prId, tid);
            if (!json) console.log(`Deleted task #${tid}`);
            return 0;
        }
        default:
            error(`Error: Unknown task subcommand: ${action}`);
            return 1;
    }
}

async function handlePipeline(
    args: string[],
    options: BitbucketOptions,
    json: boolean,
    ensureTarget: () => boolean,
    ws: string,
    repo: string,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    if (!ensureTarget()) return 1;

    const action = args[0];
    switch (action) {
        case 'list': {
            const status = options.status as
                | 'PENDING'
                | 'IN_PROGRESS'
                | 'SUCCESSFUL'
                | 'FAILED'
                | 'STOPPED'
                | 'ERROR'
                | 'PAUSED'
                | 'HALTED'
                | 'EXPIRED'
                | undefined;
            const pipelines = await client.listPipelines(ws, repo, {
                branch: options.branch,
                status,
            });
            fmt.output(json ? pipelines : fmt.formatPipelineList(pipelines), false);
            return 0;
        }
        case 'get': {
            const id = requireArg(args[1], 'pipeline uuid or build number');
            const p = await client.getPipeline(ws, repo, id);
            fmt.output(json ? p : fmt.formatPipeline(p), false);
            return 0;
        }
        case 'trigger': {
            if (!options.branch && !options.commit) {
                error('Error: --branch or --commit required');
                return 1;
            }
            const variables = parseVars(options.var);
            const p = await client.triggerPipeline(ws, repo, {
                branch: options.branch,
                commit: options.commit,
                custom: options.custom,
                variables,
            });
            fmt.output(json ? p : fmt.formatPipeline(p), false);
            return 0;
        }
        case 'stop': {
            const uuid = requireArg(args[1], 'pipeline uuid');
            await client.stopPipeline(ws, repo, uuid);
            if (!json) console.log(`Stopped pipeline ${uuid}`);
            return 0;
        }
        case 'steps': {
            const uuid = requireArg(args[1], 'pipeline uuid');
            const steps = await client.listSteps(ws, repo, uuid);
            fmt.output(json ? steps : fmt.formatStepList(steps), false);
            return 0;
        }
        case 'logs': {
            const pipelineUuid = requireArg(args[1], 'pipeline uuid');
            const stepUuid = requireArg(args[2], 'step uuid');
            if (options.follow) {
                let written = 0;
                while (true) {
                    const text = await client.getStepLog(ws, repo, pipelineUuid, stepUuid);
                    if (text.length > written) {
                        process.stdout.write(text.slice(written));
                        written = text.length;
                    }
                    const step = await client.getStep(ws, repo, pipelineUuid, stepUuid);
                    const result = step.state.result?.name;
                    const stateName = step.state.name;
                    if (
                        TERMINAL_STEP_STATES.has(stateName) ||
                        (result && TERMINAL_STEP_STATES.has(result))
                    ) {
                        // One last fetch in case anything trailed in.
                        const final = await client.getStepLog(ws, repo, pipelineUuid, stepUuid);
                        if (final.length > written) {
                            process.stdout.write(final.slice(written));
                        }
                        break;
                    }
                    await new Promise(r => setTimeout(r, 2000));
                }
                return 0;
            }
            const text = await client.getStepLog(ws, repo, pipelineUuid, stepUuid);
            console.log(text);
            return 0;
        }
        case 'schedule':
            return await handleSchedule(args.slice(1), options, json, ws, repo, client, fmt);
        default:
            error(`Error: Unknown pipeline subcommand: ${action}`);
            return 1;
    }
}

/**
 * `pipeline schedule <list|create|delete|enable|disable>`. Bitbucket can change
 * only a schedule's enabled state, so there is no `update`: a new cron pattern
 * or target means `delete` and `create`.
 */
async function handleSchedule(
    args: string[],
    options: BitbucketOptions,
    json: boolean,
    ws: string,
    repo: string,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    const action = args[0];
    switch (action) {
        case 'list': {
            const schedules = await client.listSchedules(ws, repo);
            fmt.output(json ? schedules : fmt.formatScheduleList(schedules), false);
            return 0;
        }
        case 'create': {
            const { checkCronPattern, parseSelector } =
                await import('../bitbucket/lib/schedules.ts');
            const branch = requireArg(options.branch, '--branch');
            const cron = checkCronPattern(requireArg(options.cron, '--cron'));
            const selector = parseSelector(options.custom, options.selector);
            const schedule = await client.createSchedule(ws, repo, { branch, cron, selector });
            fmt.output(json ? schedule : fmt.formatScheduleList([schedule]), false);
            return 0;
        }
        case 'delete': {
            const uuid = requireArg(args[1], 'schedule uuid');
            await client.deleteSchedule(ws, repo, uuid);
            if (!json) console.log(`Deleted schedule ${uuid}`);
            return 0;
        }
        case 'enable':
        case 'disable': {
            const uuid = requireArg(args[1], 'schedule uuid');
            const schedule = await client.setScheduleEnabled(ws, repo, uuid, action === 'enable');
            fmt.output(json ? schedule : fmt.formatScheduleList([schedule]), false);
            return 0;
        }
        default:
            error(
                `Error: Unknown pipeline schedule subcommand: ${action ?? '(none)'} ` +
                    '(expected list, create, delete, enable or disable)',
            );
            return 1;
    }
}

/**
 * `downloads <list|get|upload|delete>`: the files attached to a repository,
 * outside git. Every argument check comes before any request, and `get`
 * fetches the whole listing before it creates a folder or downloads a file.
 */
async function handleDownloads(
    args: string[],
    options: BitbucketOptions,
    json: boolean,
    ensureTarget: () => boolean,
    ws: string,
    repo: string,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    const action = args[0];
    const names = args.slice(1);
    try {
        switch (action) {
            case 'list': {
                if (!ensureTarget()) return 1;
                const downloads = await client.listDownloads(ws, repo);
                fmt.output(json ? downloads : fmt.formatDownloadList(downloads), false);
                return 0;
            }
            case 'get': {
                const download = await import('../atlassian/lib/download.ts');
                const { selectDownloads } = await import('../bitbucket/lib/downloads.ts');
                download.checkDownloadOptions(options);
                if (!ensureTarget()) return 1;

                const all = await client.listDownloads(ws, repo);
                if (all.length === 0 && names.length === 0) {
                    // Everything was asked for, and everything is nothing: not a failure.
                    console.error(`${ws}/${repo} has no downloads.`);
                    if (json) fmt.output({ directory: null, files: [] }, true);
                    return 0;
                }
                const selected = selectDownloads(all, names, options.name);
                // A download has no ID of its own, and its name is untrusted, so
                // each gets its position in the listing: an ID ends up in a local
                // filename when two names collide.
                const position = new Map(all.map((d, index) => [d, String(index + 1)]));

                const { getBitbucketAuthHeader } = await import('../bitbucket/lib/request.ts');
                const summary = await download.downloadAttachments(
                    selected.map(d => ({
                        id: position.get(d) as string,
                        name: d.name,
                        size: d.size,
                        mimeType: '',
                        url: client.downloadUrl(ws, repo, d.name),
                    })),
                    {
                        prefix: `af-bitbucket-${repo}-`,
                        out: options.out,
                        force: options.force,
                        authorization: getBitbucketAuthHeader(),
                        baseOrigin: new URL(client.downloadUrl(ws, repo, '')).origin,
                    },
                );
                const report = fmt.formatDownloadsReport(summary, `${ws}/${repo}`);
                // With --out -, the bytes were the output; only failures are reported.
                if (json) {
                    fmt.output(summary, true);
                } else {
                    if (options.out !== '-') fmt.output(report.stdout, false);
                    for (const line of report.stderr) error(line);
                }
                return summary.files.some(file => file.status === 'failed') ? 1 : 0;
            }
            case 'upload': {
                const { planUploads } = await import('../bitbucket/lib/downloads.ts');
                const { formatBytes } = await import('../utils/format-bytes.ts');
                const uploads = planUploads(names, options.as);
                if (!ensureTarget()) return 1;
                for (const upload of uploads) {
                    await client.uploadDownload(ws, repo, upload.path, upload.name);
                    if (!json) console.log(`Uploaded ${upload.name} (${formatBytes(upload.size)})`);
                }
                if (json) fmt.output({ files: uploads }, true);
                return 0;
            }
            case 'delete': {
                if (names.length === 0) throw new Error('download name required');
                if (!ensureTarget()) return 1;
                for (const name of names) {
                    await client.deleteDownload(ws, repo, name);
                    if (!json) console.log(`Deleted download ${name}`);
                }
                return 0;
            }
            default:
                error(
                    `Error: Unknown downloads subcommand: ${action ?? '(none)'} ` +
                        '(expected list, get, upload or delete)',
                );
                return 1;
        }
    } catch (err) {
        // Bitbucket answers 402 with a plain-text body, which the error parser
        // reduces to "HTTP 402: Payment Required".
        if (err instanceof AtlassianHttpError && err.status === 402) {
            error(
                'Error: Bitbucket refused with HTTP 402. Repository Downloads are not available ' +
                    'to a workspace on the Free plan; they need a Standard or Premium plan.',
            );
            return 1;
        }
        throw err;
    }
}

async function handleRepo(
    args: string[],
    options: BitbucketOptions,
    json: boolean,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    const { resolveWorkspace, resolveTarget } = await import('../bitbucket/lib/config.ts');
    const action = args[0] ?? 'get';
    switch (action) {
        case 'list': {
            // `repo list` needs only a workspace, not a specific repository.
            const ws = resolveWorkspace({ workspace: options.workspace });
            const repos = await client.listRepositories(ws, {
                query: options.query,
                role: options.role,
                sort: options.sort,
            });
            fmt.output(json ? repos : fmt.formatRepositoryList(repos), false);
            return 0;
        }
        case 'get': {
            const target = resolveTarget({ workspace: options.workspace, repo: options.repo });
            const repo = await client.getRepository(target.workspace, target.repo);
            fmt.output(json ? repo : fmt.formatRepository(repo), false);
            return 0;
        }
        default:
            error(`Error: Unknown repo subcommand: ${action} (expected list or get)`);
            return 1;
    }
}

async function handleBranch(
    args: string[],
    options: BitbucketOptions,
    json: boolean,
    ensureTarget: () => boolean,
    ws: string,
    repo: string,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    if (!ensureTarget()) return 1;
    const action = args[0] ?? 'list';
    switch (action) {
        case 'list': {
            const branches = await client.listBranches(ws, repo, {
                query: options.query,
                sort: options.sort,
            });
            fmt.output(json ? branches : fmt.formatBranchList(branches), false);
            return 0;
        }
        case 'get': {
            const name = requireArg(args[1], 'branch name');
            const branch = await client.getBranch(ws, repo, name);
            fmt.output(json ? branch : fmt.formatBranch(branch), false);
            return 0;
        }
        default:
            error(`Error: Unknown branch subcommand: ${action} (expected list or get)`);
            return 1;
    }
}

async function handleTag(
    args: string[],
    options: BitbucketOptions,
    json: boolean,
    ensureTarget: () => boolean,
    ws: string,
    repo: string,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    if (!ensureTarget()) return 1;
    const action = args[0] ?? 'list';
    switch (action) {
        case 'list': {
            const tags = await client.listTags(ws, repo, {
                query: options.query,
                sort: options.sort,
            });
            fmt.output(json ? tags : fmt.formatTagList(tags), false);
            return 0;
        }
        case 'get': {
            const name = requireArg(args[1], 'tag name');
            const tag = await client.getTag(ws, repo, name);
            fmt.output(json ? tag : fmt.formatTag(tag), false);
            return 0;
        }
        default:
            error(`Error: Unknown tag subcommand: ${action} (expected list or get)`);
            return 1;
    }
}

async function handleCommit(
    args: string[],
    options: BitbucketOptions,
    json: boolean,
    ensureTarget: () => boolean,
    ws: string,
    repo: string,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    if (!ensureTarget()) return 1;
    const action = args[0] ?? 'list';
    switch (action) {
        case 'list': {
            checkLimit(options);
            const commits = await client.listCommits(ws, repo, {
                branch: options.branch,
                include: options.include,
                exclude: options.exclude,
                limit: options.limit,
            });
            fmt.output(json ? commits : fmt.formatCommitList(commits), false);
            return 0;
        }
        case 'get': {
            const sha = requireArg(args[1], 'commit sha');
            if (options.diff) {
                console.log(await client.getDiff(ws, repo, sha));
                return 0;
            }
            if (options.patch) {
                console.log(await client.getPatch(ws, repo, sha));
                return 0;
            }
            if (options.diffstat) {
                const stat = await client.getDiffStat(ws, repo, sha);
                fmt.output(json ? stat : fmt.formatDiffStat(stat), false);
                return 0;
            }
            const commit = await client.getCommit(ws, repo, sha);
            fmt.output(json ? commit : fmt.formatCommit(commit), false);
            return 0;
        }
        default:
            error(`Error: Unknown commit subcommand: ${action} (expected list or get)`);
            return 1;
    }
}

async function handleSrc(
    args: string[],
    options: BitbucketOptions,
    json: boolean,
    ensureTarget: () => boolean,
    ws: string,
    repo: string,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    if (!ensureTarget()) return 1;
    const action = args[0];
    switch (action) {
        case 'read': {
            const path = requireArg(args[1], 'file path');
            const content = await client.readSource(ws, repo, path, options.ref);
            process.stdout.write(content);
            return 0;
        }
        case 'ls': {
            const path = args[1] ?? '';
            const entries = await client.browseSource(ws, repo, path, {
                ref: options.ref,
                recursive: options.recursive,
            });
            fmt.output(json ? entries : fmt.formatSrcList(entries), false);
            return 0;
        }
        default:
            error(
                action
                    ? `Error: Unknown src subcommand: ${action} (expected read or ls)`
                    : 'Error: src requires a subcommand (read, ls)',
            );
            return 1;
    }
}

async function handleDiff(
    args: string[],
    options: BitbucketOptions,
    json: boolean,
    ensureTarget: () => boolean,
    ws: string,
    repo: string,
    client: ClientModule,
    fmt: FmtModule,
): Promise<number> {
    if (!ensureTarget()) return 1;
    const spec = requireArg(args[0], 'revspec (e.g. main..feature)');
    if (options.stat) {
        const stat = await client.getDiffStat(ws, repo, spec);
        fmt.output(json ? stat : fmt.formatDiffStat(stat), false);
        return 0;
    }
    console.log(await client.getDiff(ws, repo, spec));
    return 0;
}
