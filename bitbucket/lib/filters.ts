/**
 * Client-side resolution-state filters for Bitbucket PR comments and tasks, and
 * the server-side `q` filter of the pull request lists.
 *
 * Kept separate from the formatters (which render to strings) because these are
 * pure data transforms over the already-drained page set. Filtering happens
 * client-side rather than via the API `q` param: resolution lives on a thread's
 * root comment, and only a client-side walk can keep a resolved root together
 * with its replies (which carry no `resolution` of their own).
 *
 * Pull request lists are the opposite case: `pullRequestQuery` builds their
 * server-side `q` filter, so that `--limit` counts only matching pull requests,
 * and `withStateClause` puts the state filter in front of it.
 */

import type { BitbucketComment, BitbucketPullRequestState, BitbucketTask } from './types.ts';

const ALL_PULL_REQUEST_STATES: BitbucketPullRequestState[] = [
    'OPEN',
    'MERGED',
    'DECLINED',
    'SUPERSEDED',
];

/**
 * The explicit `state` values to request. Bitbucket returns only OPEN pull
 * requests when `state` is absent, so `ALL` must name every state (sent as a
 * repeated `state` parameter) rather than omit the filter.
 */
export function pullRequestStates(
    state?: BitbucketPullRequestState | 'ALL',
): BitbucketPullRequestState[] {
    if (state === 'ALL') return [...ALL_PULL_REQUEST_STATES];
    return [state ?? 'OPEN'];
}

/**
 * The `q` filter of `pr list` and `pr mine`: `author.nickname="<author>"` for
 * `--author`, `draft=true` for `--draft` or `draft=false` for `--ready`, joined
 * with ` AND ` when both are given. `undefined` when there is nothing to filter.
 * The state is not part of it: the client adds it with `withStateClause`.
 */
export function pullRequestQuery(filter: { author?: string; draft?: boolean }): string | undefined {
    const clauses: string[] = [];
    if (filter.author) clauses.push(`author.nickname="${filter.author}"`);
    if (filter.draft !== undefined) clauses.push(`draft=${filter.draft}`);
    return clauses.length > 0 ? clauses.join(' AND ') : undefined;
}

/**
 * `q` with the state filter as its first clause, or `undefined` when there is no
 * `q`. Bitbucket ignores the `state` parameter of a pull request list whenever
 * `q` is present (checked 2026-12-28), so the state has to be in `q` too.
 *
 * `q` must be a single clause or clauses joined with ` AND `: it is not wrapped
 * in parentheses, so a top-level `OR` in it would escape the state clause.
 */
export function withStateClause(
    q: string | undefined,
    state?: BitbucketPullRequestState | 'ALL',
): string | undefined {
    if (!q) return undefined;
    const clauses = pullRequestStates(state).map(s => `state="${s}"`);
    const stateClause = clauses.length > 1 ? `(${clauses.join(' OR ')})` : clauses[0];
    return `${stateClause} AND ${q}`;
}

export type ResolutionFilter = 'resolved' | 'unresolved';

/**
 * Map the mutually-exclusive `--resolved` / `--unresolved` flags to a filter,
 * or `undefined` when neither is set. Assumes the caller has already rejected
 * the both-set case.
 */
export function resolutionFilterFromFlags(
    resolved?: boolean,
    unresolved?: boolean,
): ResolutionFilter | undefined {
    if (resolved) return 'resolved';
    if (unresolved) return 'unresolved';
    return undefined;
}

/**
 * Filter comments by the resolution state of their thread.
 *
 * Resolution is a thread property carried only on the thread's top-level
 * comment; replies never carry their own `resolution`. Filtering therefore
 * keeps or drops whole threads by their root: a comment survives iff its
 * top-level ancestor's resolution presence matches `filter`, so the replies of
 * a surviving thread are retained and the rendered tree stays intact.
 *
 * Returns the input array unchanged when `filter` is `undefined`.
 */
export function filterCommentsByResolution(
    comments: BitbucketComment[],
    filter: ResolutionFilter | undefined,
): BitbucketComment[] {
    if (!filter) return comments;

    const byId = new Map<number, BitbucketComment>();
    for (const c of comments) byId.set(c.id, c);

    // Walk `parent.id` up to the thread's top-level ancestor. Guard against
    // cyclic or missing parent references: a visited-set bounds any loop, and a
    // parent id absent from the fetched set makes the nearest reachable comment
    // the effective root rather than crashing.
    const rootOf = (comment: BitbucketComment): BitbucketComment => {
        const seen = new Set<number>();
        let current = comment;
        while (current.parent?.id !== undefined) {
            if (seen.has(current.id)) break;
            seen.add(current.id);
            const parent = byId.get(current.parent.id);
            if (parent === undefined) break;
            current = parent;
        }
        return current;
    };

    const wantResolved = filter === 'resolved';
    return comments.filter(c => (rootOf(c).resolution != null) === wantResolved);
}

/**
 * Filter tasks by their resolution state. Tasks carry per-task `state` with no
 * nesting, so this is a flat match. Returns the input unchanged when `filter`
 * is `undefined`.
 */
export function filterTasksByResolution(
    tasks: BitbucketTask[],
    filter: ResolutionFilter | undefined,
): BitbucketTask[] {
    if (!filter) return tasks;
    const wantState = filter === 'resolved' ? 'RESOLVED' : 'UNRESOLVED';
    return tasks.filter(t => t.state === wantState);
}
