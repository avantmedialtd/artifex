import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AtlassianHttpError } from '../../atlassian/lib/request.ts';
import * as bbRequestModule from './request.ts';
import type { BitbucketPullRequest, BitbucketPullRequestState } from './types.ts';
import {
    buildCommentBody,
    buildTaskBody,
    buildTriggerBody,
    resolveComment,
    reopenComment,
    getCurrentUser,
    listRepositories,
    listBranches,
    getBranch,
    listTags,
    getTag,
    listCommits,
    getCommit,
    getDiff,
    getPatch,
    getDiffStat,
    readSource,
    browseSource,
    listPullRequestActivity,
    listPullRequestStatuses,
    listPullRequests,
    listUserWorkspaces,
    listWorkspacePullRequestsForUser,
    listMyPullRequests,
    listPullRequestSignals,
    createPullRequest,
    updatePullRequest,
    listSchedules,
    createSchedule,
    setScheduleEnabled,
    deleteSchedule,
    listDownloads,
    downloadUrl,
    uploadDownload,
    deleteDownload,
} from './client.ts';

// resolveComment / reopenComment are thin HTTP wrappers with no body-builder to
// unit-test in isolation, so mock the request layer and assert the method + URL
// of the `/resolve` sub-resource — the riskiest, API-shape-dependent part.
vi.mock('./request.ts', () => ({
    bbRequest: vi.fn(),
    bbPaginate: vi.fn(),
    bbRequestText: vi.fn(),
    bbUpload: vi.fn(),
}));

const RESOLVE_URL =
    'https://api.bitbucket.org/2.0/repositories/ws/repo/pullrequests/42/comments/5/resolve';

describe('resolveComment / reopenComment', () => {
    beforeEach(() => {
        vi.mocked(bbRequestModule.bbRequest).mockReset();
        vi.mocked(bbRequestModule.bbRequest).mockResolvedValue({} as never);
    });

    it('resolveComment POSTs to the /resolve sub-resource', async () => {
        await resolveComment('ws', 'repo', 42, 5);
        expect(bbRequestModule.bbRequest).toHaveBeenCalledWith(RESOLVE_URL, {
            method: 'POST',
            body: '{}',
        });
    });

    it('reopenComment DELETEs the /resolve sub-resource', async () => {
        await reopenComment('ws', 'repo', 42, 5);
        expect(bbRequestModule.bbRequest).toHaveBeenCalledWith(RESOLVE_URL, {
            method: 'DELETE',
        });
    });
});

describe('buildCommentBody', () => {
    it('builds general comment body', () => {
        expect(buildCommentBody({ body: 'looks good' })).toEqual({
            content: { raw: 'looks good' },
        });
    });

    it('builds inline comment body with `to` line', () => {
        expect(
            buildCommentBody({ body: 'see here', inline: { path: 'src/foo.ts', to: 10 } }),
        ).toEqual({
            content: { raw: 'see here' },
            inline: { path: 'src/foo.ts', to: 10 },
        });
    });

    it('builds inline comment body with `from` line', () => {
        expect(
            buildCommentBody({ body: 'old line', inline: { path: 'src/foo.ts', from: 5 } }),
        ).toEqual({
            content: { raw: 'old line' },
            inline: { path: 'src/foo.ts', from: 5 },
        });
    });

    it('builds reply comment body', () => {
        expect(buildCommentBody({ body: 'agreed', parentId: 100 })).toEqual({
            content: { raw: 'agreed' },
            parent: { id: 100 },
        });
    });

    it('builds inline reply (parent + inline)', () => {
        expect(
            buildCommentBody({
                body: '+1',
                parentId: 100,
                inline: { path: 'src/foo.ts', to: 10 },
            }),
        ).toEqual({
            content: { raw: '+1' },
            inline: { path: 'src/foo.ts', to: 10 },
            parent: { id: 100 },
        });
    });
});

describe('buildTaskBody', () => {
    it('builds standalone task body', () => {
        expect(buildTaskBody({ body: 'rename this' })).toEqual({
            content: { raw: 'rename this' },
        });
    });

    it('builds task body linked to a comment', () => {
        expect(buildTaskBody({ body: 'rename this', onCommentId: 100 })).toEqual({
            content: { raw: 'rename this' },
            comment: { id: 100 },
        });
    });
});

describe('buildTriggerBody', () => {
    it('builds branch trigger', () => {
        expect(buildTriggerBody({ branch: 'main' })).toEqual({
            target: {
                type: 'pipeline_ref_target',
                ref_type: 'branch',
                ref_name: 'main',
            },
        });
    });

    it('builds commit trigger', () => {
        expect(buildTriggerBody({ commit: 'abc123' })).toEqual({
            target: {
                type: 'pipeline_commit_target',
                commit: { type: 'commit', hash: 'abc123' },
            },
        });
    });

    it('builds commit trigger anchored on a branch', () => {
        expect(buildTriggerBody({ commit: 'abc123', branch: 'main' })).toEqual({
            target: {
                type: 'pipeline_commit_target',
                commit: { type: 'commit', hash: 'abc123' },
                ref_type: 'branch',
                ref_name: 'main',
            },
        });
    });

    it('builds custom pipeline trigger on branch', () => {
        expect(buildTriggerBody({ branch: 'main', custom: 'nightly' })).toEqual({
            target: {
                type: 'pipeline_ref_target',
                ref_type: 'branch',
                ref_name: 'main',
                selector: { type: 'custom', pattern: 'nightly' },
            },
        });
    });

    it('builds trigger with variables', () => {
        expect(
            buildTriggerBody({
                branch: 'main',
                variables: [
                    { key: 'FOO', value: 'bar' },
                    { key: 'BAZ', value: 'qux' },
                ],
            }),
        ).toEqual({
            target: {
                type: 'pipeline_ref_target',
                ref_type: 'branch',
                ref_name: 'main',
            },
            variables: [
                { key: 'FOO', value: 'bar' },
                { key: 'BAZ', value: 'qux' },
            ],
        });
    });

    it('throws when neither branch nor commit is supplied', () => {
        expect(() => buildTriggerBody({})).toThrow(/--branch or --commit/);
    });
});

// --- Read surface: assert exact request URLs ----------------------------

const BASE = 'https://api.bitbucket.org/2.0';
const REPO = `${BASE}/repositories/ws/repo`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function* gen(items: any[]): AsyncGenerator<unknown> {
    for (const it of items) yield it;
}

describe('read surface client URLs', () => {
    beforeEach(() => {
        vi.mocked(bbRequestModule.bbRequest)
            .mockReset()
            .mockResolvedValue({} as never);
        vi.mocked(bbRequestModule.bbRequestText)
            .mockReset()
            .mockResolvedValue('' as never);
        vi.mocked(bbRequestModule.bbPaginate)
            .mockReset()
            .mockImplementation(() => gen([]) as never);
    });

    it('getCurrentUser hits /user', async () => {
        await getCurrentUser();
        expect(bbRequestModule.bbRequest).toHaveBeenCalledWith(`${BASE}/user`);
    });

    it('listRepositories targets the workspace with q/role/sort', async () => {
        await listRepositories('ws', {
            query: 'name~"api"',
            role: 'contributor',
            sort: '-updated_on',
        });
        const url = vi.mocked(bbRequestModule.bbPaginate).mock.calls[0][0] as string;
        expect(url.startsWith(`${BASE}/repositories/ws?`)).toBe(true);
        expect(url).toContain('role=contributor');
        expect(url).toContain('sort=-updated_on');
        expect(url).toContain('q=');
    });

    it('listBranches / getBranch hit refs/branches', async () => {
        await listBranches('ws', 'repo');
        expect(bbRequestModule.bbPaginate).toHaveBeenCalledWith(`${REPO}/refs/branches`);
        await getBranch('ws', 'repo', 'feature/x');
        expect(bbRequestModule.bbRequest).toHaveBeenCalledWith(`${REPO}/refs/branches/feature%2Fx`);
    });

    it('listTags / getTag hit refs/tags', async () => {
        await listTags('ws', 'repo');
        expect(bbRequestModule.bbPaginate).toHaveBeenCalledWith(`${REPO}/refs/tags`);
        await getTag('ws', 'repo', 'v1.2.0');
        expect(bbRequestModule.bbRequest).toHaveBeenCalledWith(`${REPO}/refs/tags/v1.2.0`);
    });

    it('listCommits scopes by branch and forwards include/exclude', async () => {
        await listCommits('ws', 'repo', {
            branch: 'main',
            include: ['feature'],
            exclude: ['main'],
        });
        expect(bbRequestModule.bbPaginate).toHaveBeenCalledWith(
            `${REPO}/commits/main?include=feature&exclude=main`,
        );
    });

    it('listCommits stops at the limit even when more pages exist', async () => {
        vi.mocked(bbRequestModule.bbPaginate).mockImplementation(
            () => gen([1, 2, 3, 4, 5].map(n => ({ hash: `h${n}` }))) as never,
        );
        const out = await listCommits('ws', 'repo', { limit: 2 });
        expect(out).toHaveLength(2);
    });

    it('getCommit hits /commit/{sha}', async () => {
        await getCommit('ws', 'repo', 'abc123');
        expect(bbRequestModule.bbRequest).toHaveBeenCalledWith(`${REPO}/commit/abc123`);
    });

    it('getDiff / getPatch use the text endpoint with the revspec', async () => {
        await getDiff('ws', 'repo', 'main..feature');
        expect(bbRequestModule.bbRequestText).toHaveBeenCalledWith(`${REPO}/diff/main..feature`);
        await getPatch('ws', 'repo', 'abc123');
        expect(bbRequestModule.bbRequestText).toHaveBeenCalledWith(`${REPO}/patch/abc123`);
    });

    it('getDiffStat paginates the diffstat endpoint', async () => {
        await getDiffStat('ws', 'repo', 'main..feature');
        expect(bbRequestModule.bbPaginate).toHaveBeenCalledWith(`${REPO}/diffstat/main..feature`);
    });

    it('readSource encodes ref segment but keeps the path slashes', async () => {
        await readSource('ws', 'repo', 'src/index.ts', 'develop');
        expect(bbRequestModule.bbRequestText).toHaveBeenCalledWith(
            `${REPO}/src/develop/src/index.ts`,
        );
    });

    it('browseSource lists a directory with a trailing slash and max_depth', async () => {
        await browseSource('ws', 'repo', 'src', { ref: 'main', recursive: true });
        expect(bbRequestModule.bbPaginate).toHaveBeenCalledWith(
            `${REPO}/src/main/src/?max_depth=100`,
        );
        await browseSource('ws', 'repo', '', { ref: 'main' });
        expect(bbRequestModule.bbPaginate).toHaveBeenCalledWith(`${REPO}/src/main/`);
    });

    it('PR activity and statuses hit their sub-resources', async () => {
        await listPullRequestActivity('ws', 'repo', 42);
        expect(bbRequestModule.bbPaginate).toHaveBeenCalledWith(`${REPO}/pullrequests/42/activity`);
        await listPullRequestStatuses('ws', 'repo', 42);
        expect(bbRequestModule.bbPaginate).toHaveBeenCalledWith(`${REPO}/pullrequests/42/statuses`);
    });

    it('readSource hash-resolves a slashed ref so the slash is not a path delimiter', async () => {
        vi.mocked(bbRequestModule.bbRequest).mockResolvedValueOnce({
            target: { hash: 'HASH123' },
        } as never);
        await readSource('ws', 'repo', 'a/b.ts', 'feature/x');
        // the slashed ref is looked up via the leaf branch endpoint...
        expect(bbRequestModule.bbRequest).toHaveBeenCalledWith(`${REPO}/refs/branches/feature%2Fx`);
        // ...and the file read uses the resolved hash in the ref position
        expect(bbRequestModule.bbRequestText).toHaveBeenCalledWith(`${REPO}/src/HASH123/a/b.ts`);
    });

    it('getDiff hash-resolves a slashed side of a revspec', async () => {
        vi.mocked(bbRequestModule.bbRequest).mockResolvedValueOnce({
            target: { hash: 'H9' },
        } as never);
        await getDiff('ws', 'repo', 'main..feature/x');
        expect(bbRequestModule.bbRequestText).toHaveBeenCalledWith(`${REPO}/diff/main..H9`);
    });

    it('getDiff does NOT fetch for a slash-free revspec', async () => {
        await getDiff('ws', 'repo', 'main..feature');
        expect(bbRequestModule.bbRequest).not.toHaveBeenCalled();
        expect(bbRequestModule.bbRequestText).toHaveBeenCalledWith(`${REPO}/diff/main..feature`);
    });

    it('listCommits clamps an invalid limit to the default instead of draining', async () => {
        vi.mocked(bbRequestModule.bbPaginate).mockImplementation(
            () => gen(Array.from({ length: 30 }, (_, i) => ({ hash: `h${i}` }))) as never,
        );
        const out = await listCommits('ws', 'repo', { limit: NaN as unknown as number });
        expect(out).toHaveLength(25);
    });
});

// --- Pull request update ------------------------------------------------------

// `buildPullRequestUpdate` (update.ts) decides the body; the client must send it
// as given, adding and dropping nothing.
describe('createPullRequest', () => {
    beforeEach(() => {
        vi.mocked(bbRequestModule.bbRequest)
            .mockReset()
            .mockResolvedValue({ id: 1 } as never);
    });

    it('sends no reviewers for an empty reviewer list, which `--reviewers ""` gives', async () => {
        await createPullRequest('ws', 'repo', {
            title: 'T',
            source: 'feature/x',
            reviewerAccountIds: [],
        });
        const [url, init] = vi.mocked(bbRequestModule.bbRequest).mock.calls[0] ?? [];
        expect(url).toBe(`${REPO}/pullrequests`);
        expect(JSON.parse(init?.body as string)).toStrictEqual({
            title: 'T',
            source: { branch: { name: 'feature/x' } },
        });
    });
});

describe('updatePullRequest', () => {
    beforeEach(() => {
        vi.mocked(bbRequestModule.bbRequest)
            .mockReset()
            .mockResolvedValue({ id: 42, title: 'T' } as never);
    });

    it('PUTs the body to the pull request URL, serialized unchanged', async () => {
        const body = {
            title: 'T',
            description: '',
            reviewers: [{ account_id: 'a1' }, { account_id: 'a2' }],
            draft: false,
        };
        const result = await updatePullRequest('ws', 'repo', 42, body);
        expect(bbRequestModule.bbRequest).toHaveBeenCalledTimes(1);
        expect(bbRequestModule.bbRequest).toHaveBeenCalledWith(`${REPO}/pullrequests/42`, {
            method: 'PUT',
            body: JSON.stringify(body),
        });
        expect(result).toEqual({ id: 42, title: 'T' });
    });

    it('adds no field the body does not carry', async () => {
        await updatePullRequest('ws', 'repo', 7, { draft: true });
        const [url, init] = vi.mocked(bbRequestModule.bbRequest).mock.calls[0] ?? [];
        expect(url).toBe(`${REPO}/pullrequests/7`);
        expect(JSON.parse(init?.body as string)).toStrictEqual({ draft: true });
    });
});

// --- Pull request state parameters ----------------------------------------

describe('listPullRequests state params', () => {
    beforeEach(() => {
        vi.mocked(bbRequestModule.bbPaginate)
            .mockReset()
            .mockImplementation(() => gen([]) as never);
    });

    function requestedUrl(): URL {
        return new URL(vi.mocked(bbRequestModule.bbPaginate).mock.calls[0][0] as string);
    }

    it('sends every state as a repeated param for ALL', async () => {
        await listPullRequests('ws', 'repo', { state: 'ALL' });
        const url = requestedUrl();
        expect(url.pathname).toBe('/2.0/repositories/ws/repo/pullrequests');
        expect(url.searchParams.getAll('state')).toEqual([
            'OPEN',
            'MERGED',
            'DECLINED',
            'SUPERSEDED',
        ]);
    });

    it('sends a single state param for MERGED', async () => {
        await listPullRequests('ws', 'repo', { state: 'MERGED' });
        expect(requestedUrl().searchParams.getAll('state')).toEqual(['MERGED']);
    });

    it('sends state=OPEN when no state is given', async () => {
        await listPullRequests('ws', 'repo');
        expect(requestedUrl().searchParams.getAll('state')).toEqual(['OPEN']);
    });

    it('sends the state both in front of q and as a param', async () => {
        await listPullRequests('ws', 'repo', { state: 'OPEN', q: 'source.branch.name="feat"' });
        const url = requestedUrl();
        expect(url.searchParams.get('q')).toBe('state="OPEN" AND source.branch.name="feat"');
        expect(url.searchParams.getAll('state')).toEqual(['OPEN']);
    });
});

// --- Review data (participants/reviewers) on the list requests ----------------

describe('review fields on the pull request list requests', () => {
    const FIELDS = '+values.participants,+values.reviewers';
    const RAW_FIELDS = '%2Bvalues.participants%2C%2Bvalues.reviewers';

    const LIST_CALLS = [
        {
            name: 'listPullRequests',
            list: () => listPullRequests('ws', 'repo', { q: 'source.branch.name="feat"' }),
            others: { state: ['OPEN'], q: ['state="OPEN" AND source.branch.name="feat"'] },
            next: `${REPO}/pullrequests?state=OPEN&page=2`,
        },
        {
            name: 'listWorkspacePullRequestsForUser',
            list: () => listWorkspacePullRequestsForUser('ws', '{me-uuid}', { state: 'MERGED' }),
            others: { state: ['MERGED'], sort: ['-updated_on'] },
            next: `${BASE}/workspaces/ws/pullrequests/%7Bme-uuid%7D?state=MERGED&sort=-updated_on&page=2`,
        },
    ];

    beforeEach(() => {
        vi.mocked(bbRequestModule.bbPaginate)
            .mockReset()
            .mockImplementation(() => gen([]) as never);
    });

    function paginateCall() {
        const call = vi.mocked(bbRequestModule.bbPaginate).mock.calls[0];
        return { url: call?.[0] as string, mapNext: call?.[1]?.mapNext };
    }

    /** The still-encoded values of every `fields` parameter in `url`. */
    function rawFields(url: string): string[] {
        return [...url.matchAll(/[?&]fields=([^&]*)/g)].map(m => m[1] as string);
    }

    it.each(LIST_CALLS)(
        '$name requests the review fields, %2B-encoded',
        async ({ list, others }) => {
            await list();
            const { url } = paginateCall();
            const parsed = new URL(url);
            expect(parsed.searchParams.getAll('fields')).toEqual([FIELDS]);
            expect(rawFields(url)).toEqual([RAW_FIELDS]);
            expect(rawFields(url)[0]).not.toContain('+');
            for (const [key, values] of Object.entries(others)) {
                expect(parsed.searchParams.getAll(key)).toEqual(values);
            }
        },
    );

    it.each(LIST_CALLS)(
        '$name passes a mapNext that adds fields to a next URL lacking it',
        async ({ list, next }) => {
            await list();
            const { mapNext } = paginateCall();
            expect(mapNext).toBeTypeOf('function');
            const mapped = mapNext!(next);
            const parsed = new URL(mapped);
            expect(parsed.searchParams.getAll('fields')).toEqual([FIELDS]);
            expect(rawFields(mapped)).toEqual([RAW_FIELDS]);
            expect(parsed.searchParams.get('page')).toBe('2');
            expect(mapped.startsWith(next.split('?')[0] as string)).toBe(true);
        },
    );

    it.each(LIST_CALLS)(
        '$name passes a mapNext that replaces a fields echoed with a literal +',
        async ({ list, next }) => {
            await list();
            const { mapNext } = paginateCall();
            // A literal `+` decodes as a space, so this echo would match nothing.
            const mapped = mapNext!(`${next}&fields=+values.participants,+values.reviewers`);
            const parsed = new URL(mapped);
            expect(parsed.searchParams.getAll('fields')).toEqual([FIELDS]);
            expect(rawFields(mapped)).toEqual([RAW_FIELDS]);
            expect(parsed.searchParams.get('page')).toBe('2');
        },
    );
});

// --- The q filter on the pull request list requests ---------------------------

// `--author` and `--draft` / `--ready` reach both list endpoints as `q`, which is
// set again on every `next` URL, so the filter never depends on Bitbucket
// echoing it there. The state goes in front of the filter, because Bitbucket
// ignores the `state` parameter when `q` is present.
describe('q on the pull request list requests', () => {
    type ListState = BitbucketPullRequestState | 'ALL';

    const Q = 'author.nickname="alice" AND draft=true';
    const SENT_Q = `state="OPEN" AND ${Q}`;
    const FIELDS = '+values.participants,+values.reviewers';

    const LIST_CALLS = [
        {
            name: 'listPullRequests',
            list: (q?: string, state?: ListState) => listPullRequests('ws', 'repo', { q, state }),
            others: { state: ['OPEN'] },
            next: `${REPO}/pullrequests?state=OPEN&page=2`,
        },
        {
            name: 'listWorkspacePullRequestsForUser',
            list: (q?: string, state?: ListState) =>
                listWorkspacePullRequestsForUser('ws', '{me-uuid}', { q, state }),
            others: { state: ['OPEN'], sort: ['-updated_on'] },
            next: `${BASE}/workspaces/ws/pullrequests/%7Bme-uuid%7D?state=OPEN&sort=-updated_on&page=2`,
        },
    ];

    beforeEach(() => {
        vi.mocked(bbRequestModule.bbPaginate)
            .mockReset()
            .mockImplementation(() => gen([]) as never);
    });

    function paginateCall(): { url: URL; mapNext: (next: string) => string } {
        const call = vi.mocked(bbRequestModule.bbPaginate).mock.calls[0];
        const mapNext = call?.[1]?.mapNext;
        if (!mapNext) throw new Error('expected a mapNext hook');
        return { url: new URL(call?.[0] as string), mapNext };
    }

    it.each(LIST_CALLS)(
        '$name sends q on its first URL next to fields, state and sort',
        async ({ list, others }) => {
            await list(Q);
            const { url } = paginateCall();
            expect(url.searchParams.getAll('q')).toEqual([SENT_Q]);
            expect(url.searchParams.getAll('fields')).toEqual([FIELDS]);
            for (const [key, values] of Object.entries(others)) {
                expect(url.searchParams.getAll(key)).toEqual(values);
            }
        },
    );

    it.each(LIST_CALLS)('$name adds q to a next URL that lacks it', async ({ list, next }) => {
        await list(Q);
        const mapped = new URL(paginateCall().mapNext(next));
        expect(mapped.searchParams.getAll('q')).toEqual([SENT_Q]);
        expect(mapped.searchParams.getAll('fields')).toEqual([FIELDS]);
        expect(mapped.searchParams.get('page')).toBe('2');
    });

    it.each(LIST_CALLS)(
        '$name replaces a q that a next URL echoes, leaving exactly one',
        async ({ list, next }) => {
            await list(Q);
            const { mapNext } = paginateCall();
            const echoed = `${next}&${new URLSearchParams({ q: SENT_Q }).toString()}`;
            const stale = `${next}&${new URLSearchParams([
                ['q', 'draft=false'],
                ['q', 'draft=true'],
            ]).toString()}`;
            for (const input of [echoed, stale]) {
                const mapped = new URL(mapNext(input));
                expect(mapped.searchParams.getAll('q')).toEqual([SENT_Q]);
                expect(mapped.searchParams.get('page')).toBe('2');
            }
        },
    );

    it.each(LIST_CALLS)(
        '$name puts a single state in q, on its first URL and on a next URL without q',
        async ({ list, next }) => {
            await list('draft=false', 'MERGED');
            const { url, mapNext } = paginateCall();
            const sent = 'state="MERGED" AND draft=false';
            expect(url.searchParams.getAll('q')).toEqual([sent]);
            expect(url.searchParams.getAll('state')).toEqual(['MERGED']);
            expect(new URL(mapNext(next)).searchParams.getAll('q')).toEqual([sent]);
        },
    );

    it.each(LIST_CALLS)(
        '$name puts every state in q for ALL, on its first URL and on a next URL without q',
        async ({ list, next }) => {
            await list('draft=false', 'ALL');
            const { url, mapNext } = paginateCall();
            const sent =
                '(state="OPEN" OR state="MERGED" OR state="DECLINED" OR state="SUPERSEDED")' +
                ' AND draft=false';
            expect(url.searchParams.getAll('q')).toEqual([sent]);
            expect(url.searchParams.getAll('state')).toEqual([
                'OPEN',
                'MERGED',
                'DECLINED',
                'SUPERSEDED',
            ]);
            expect(new URL(mapNext(next)).searchParams.getAll('q')).toEqual([sent]);
        },
    );

    it.each(LIST_CALLS)('$name sends no q without a filter', async ({ list, next }) => {
        await list(undefined, 'MERGED');
        const { url, mapNext } = paginateCall();
        expect(url.searchParams.getAll('state')).toEqual(['MERGED']);
        expect(url.searchParams.has('q')).toBe(false);
        expect(new URL(mapNext(next)).searchParams.has('q')).toBe(false);
    });
});

// --- My pull requests across workspaces ---------------------------------------

const ME = { account_id: 'acc-1', display_name: 'Me', uuid: '{me-uuid}' };

function pr(id: number, repo: string, updated: string): BitbucketPullRequest {
    return {
        id,
        title: `PR ${id}`,
        state: 'OPEN',
        author: { type: 'user', account_id: 'acc-1', display_name: 'Me' },
        source: { branch: { name: `feature-${id}` } },
        destination: { branch: { name: 'main' }, repository: { full_name: repo } },
        created_on: updated,
        updated_on: updated,
    };
}

/** An async iterable whose first page request rejects with `err`. */
function failing(err: Error): AsyncIterable<never> {
    return { [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(err) }) };
}

/** Route bbPaginate by URL: `/user/workspaces` → slugs, `/workspaces/{ws}/…` → handler. */
function routePaginate(
    slugs: string[],
    byWorkspace: Record<string, () => AsyncIterable<unknown>>,
): void {
    vi.mocked(bbRequestModule.bbPaginate).mockImplementation(((url: string) => {
        if (url === `${BASE}/user/workspaces`) {
            return gen(slugs.map(slug => ({ workspace: { slug } })));
        }
        const match = /\/workspaces\/([^/]+)\/pullrequests\//.exec(url);
        const handler = match ? byWorkspace[decodeURIComponent(match[1] as string)] : undefined;
        if (!handler) throw new Error(`unexpected URL ${url}`);
        return handler();
    }) as never);
}

function paginatedUrls(): string[] {
    return vi.mocked(bbRequestModule.bbPaginate).mock.calls.map(c => c[0] as string);
}

describe('listUserWorkspaces / listWorkspacePullRequestsForUser', () => {
    beforeEach(() => {
        vi.mocked(bbRequestModule.bbPaginate)
            .mockReset()
            .mockImplementation(() => gen([]) as never);
    });

    it('listUserWorkspaces paginates /user/workspaces', async () => {
        vi.mocked(bbRequestModule.bbPaginate).mockImplementation(
            () => gen([{ workspace: { slug: 'a' } }, { workspace: { slug: 'b' } }]) as never,
        );
        const out = await listUserWorkspaces();
        expect(bbRequestModule.bbPaginate).toHaveBeenCalledWith(`${BASE}/user/workspaces`);
        expect(out.map(w => w.workspace.slug)).toEqual(['a', 'b']);
    });

    it('targets the workspace endpoint with encoded uuid, states, and sort', async () => {
        await listWorkspacePullRequestsForUser('ws', '{me-uuid}', { state: 'ALL' });
        const raw = paginatedUrls()[0] as string;
        expect(raw.startsWith(`${BASE}/workspaces/ws/pullrequests/%7Bme-uuid%7D?`)).toBe(true);
        const url = new URL(raw);
        expect(url.searchParams.getAll('state')).toEqual([
            'OPEN',
            'MERGED',
            'DECLINED',
            'SUPERSEDED',
        ]);
        expect(url.searchParams.get('sort')).toBe('-updated_on');
    });

    it('stops paginating once the limit is reached', async () => {
        let pulled = 0;
        vi.mocked(bbRequestModule.bbPaginate).mockImplementation(
            () =>
                (async function* () {
                    for (let i = 1; i <= 10; i++) {
                        pulled++;
                        yield pr(i, 'ws/r', `2026-01-${String(i).padStart(2, '0')}T00:00:00Z`);
                    }
                })() as never,
        );
        const out = await listWorkspacePullRequestsForUser('ws', '{me-uuid}', { limit: 3 });
        expect(out).toHaveLength(3);
        expect(pulled).toBe(3);
    });
});

describe('listMyPullRequests', () => {
    beforeEach(() => {
        vi.mocked(bbRequestModule.bbRequest)
            .mockReset()
            .mockResolvedValue(ME as never);
        vi.mocked(bbRequestModule.bbPaginate).mockReset();
    });

    it('discovers workspaces and queries each for the authenticated uuid', async () => {
        routePaginate(['w1', 'w2'], {
            w1: () => gen([pr(1, 'w1/api', '2026-09-01T00:00:00Z')]),
            w2: () => gen([pr(2, 'w2/web', '2026-09-02T00:00:00Z')]),
        });
        const { pullRequests, skipped } = await listMyPullRequests();

        expect(bbRequestModule.bbRequest).toHaveBeenCalledWith(`${BASE}/user`);
        const urls = paginatedUrls();
        expect(urls).toContain(`${BASE}/user/workspaces`);
        expect(
            urls.some(u => u.startsWith(`${BASE}/workspaces/w1/pullrequests/%7Bme-uuid%7D?`)),
        ).toBe(true);
        expect(
            urls.some(u => u.startsWith(`${BASE}/workspaces/w2/pullrequests/%7Bme-uuid%7D?`)),
        ).toBe(true);
        expect(new URL(urls[1] as string).searchParams.getAll('state')).toEqual(['OPEN']);
        expect(pullRequests.map(p => p.id)).toEqual([2, 1]);
        expect(skipped).toEqual([]);
    });

    it('falls back to account_id when the account has no uuid', async () => {
        vi.mocked(bbRequestModule.bbRequest).mockResolvedValue({
            account_id: 'acc-1',
            display_name: 'Me',
        } as never);
        routePaginate([], { w1: () => gen([]) });
        await listMyPullRequests({ workspace: 'w1' });
        expect(paginatedUrls()[0]?.startsWith(`${BASE}/workspaces/w1/pullrequests/acc-1?`)).toBe(
            true,
        );
    });

    it('forwards q to the request of every workspace', async () => {
        routePaginate(['w1', 'w2'], { w1: () => gen([]), w2: () => gen([]) });
        await listMyPullRequests({ q: 'draft=false' });
        const workspaceUrls = paginatedUrls().filter(u => u.includes('/pullrequests/'));
        expect(workspaceUrls).toHaveLength(2);
        for (const url of workspaceUrls) {
            expect(new URL(url).searchParams.getAll('q')).toEqual(['state="OPEN" AND draft=false']);
        }
    });

    it('an explicit workspace skips /user/workspaces', async () => {
        routePaginate(['w1', 'w2'], { w1: () => gen([pr(1, 'w1/api', '2026-09-01T00:00:00Z')]) });
        const { pullRequests } = await listMyPullRequests({ workspace: 'w1' });
        expect(paginatedUrls()).not.toContain(`${BASE}/user/workspaces`);
        expect(paginatedUrls()).toHaveLength(1);
        expect(pullRequests.map(p => p.id)).toEqual([1]);
    });

    it('merges results across workspaces newest-updated first', async () => {
        routePaginate(['w1', 'w2'], {
            w1: () =>
                gen([
                    pr(10, 'w1/a', '2026-09-05T00:00:00Z'),
                    pr(11, 'w1/a', '2026-09-01T00:00:00Z'),
                ]),
            w2: () =>
                gen([
                    pr(20, 'w2/b', '2026-09-07T00:00:00Z'),
                    pr(21, 'w2/b', '2026-09-03T00:00:00Z'),
                ]),
        });
        const { pullRequests } = await listMyPullRequests();
        expect(pullRequests.map(p => p.id)).toEqual([20, 10, 21, 11]);
    });

    it('a global limit returns the true top-N across workspaces and stops early', async () => {
        const pulled: Record<string, number> = { w1: 0, w2: 0 };
        function counted(ws: string, prs: BitbucketPullRequest[]) {
            return async function* () {
                for (const p of prs) {
                    pulled[ws] = (pulled[ws] ?? 0) + 1;
                    yield p;
                }
            };
        }
        routePaginate(['w1', 'w2'], {
            // Each workspace yields newest first, as requested via sort=-updated_on.
            w1: counted('w1', [
                pr(10, 'w1/a', '2026-09-09T00:00:00Z'),
                pr(11, 'w1/a', '2026-09-08T00:00:00Z'),
                pr(12, 'w1/a', '2026-09-01T00:00:00Z'),
                pr(13, 'w1/a', '2026-08-01T00:00:00Z'),
            ]),
            w2: counted('w2', [
                pr(20, 'w2/b', '2026-09-10T00:00:00Z'),
                pr(21, 'w2/b', '2026-09-02T00:00:00Z'),
                pr(22, 'w2/b', '2026-08-02T00:00:00Z'),
            ]),
        });
        const { pullRequests } = await listMyPullRequests({ limit: 2 });
        expect(pullRequests.map(p => p.id)).toEqual([20, 10]);
        expect(pulled).toEqual({ w1: 2, w2: 2 });
    });

    it.each([403, 404])('skips a workspace answering %i and reports it', async status => {
        routePaginate(['w1', 'w2'], {
            w1: () => gen([pr(1, 'w1/api', '2026-09-01T00:00:00Z')]),
            w2: () => failing(new AtlassianHttpError('You may not have access', status)),
        });
        const { pullRequests, skipped } = await listMyPullRequests();
        expect(pullRequests.map(p => p.id)).toEqual([1]);
        expect(skipped).toEqual([{ workspace: 'w2', status, message: 'You may not have access' }]);
    });

    it.each([401, 500])('propagates a %i from a workspace', async status => {
        routePaginate(['w1', 'w2'], {
            w1: () => gen([pr(1, 'w1/api', '2026-09-01T00:00:00Z')]),
            w2: () => failing(new AtlassianHttpError('boom', status)),
        });
        await expect(listMyPullRequests()).rejects.toThrow('boom');
    });

    it('propagates a failure of /user/workspaces itself', async () => {
        vi.mocked(bbRequestModule.bbPaginate).mockImplementation(
            () => failing(new AtlassianHttpError('nope', 403)) as never,
        );
        await expect(listMyPullRequests()).rejects.toThrow('nope');
    });

    it('rewrites a 403 on /user into the Account read scope hint', async () => {
        vi.mocked(bbRequestModule.bbRequest).mockRejectedValue(
            new AtlassianHttpError(
                'Your credentials lack one or more required privilege scopes.',
                403,
            ),
        );
        await expect(listMyPullRequests()).rejects.toThrow(/Account read scope/);
        expect(bbRequestModule.bbPaginate).not.toHaveBeenCalled();
    });

    it('queries at most 4 workspaces at once', async () => {
        let active = 0;
        let peak = 0;
        const slow = () =>
            (async function* () {
                active++;
                peak = Math.max(peak, active);
                await new Promise(resolve => setTimeout(resolve, 5));
                active--;
                yield* [];
            })();
        const slugs = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6'];
        routePaginate(slugs, Object.fromEntries(slugs.map(s => [s, slow])));
        await listMyPullRequests();
        expect(peak).toBe(4);
        expect(paginatedUrls()).toHaveLength(7);
    });

    it('never requests the removed cross-workspace /pullrequests/{user} endpoint', async () => {
        routePaginate(['w1'], { w1: () => gen([pr(1, 'w1/api', '2026-09-01T00:00:00Z')]) });
        await listMyPullRequests({ state: 'ALL', limit: 5 });
        const all = [
            ...paginatedUrls(),
            ...vi.mocked(bbRequestModule.bbRequest).mock.calls.map(c => c[0] as string),
        ];
        expect(all.some(u => u.startsWith(`${BASE}/pullrequests/`))).toBe(false);
    });
});

// --- Per-PR merge signals (--checks) ------------------------------------------

describe('listPullRequestSignals', () => {
    const selfUrl = (id: number) => `${BASE}/repositories/ws/repo/pullrequests/${id}`;

    /** An OPEN pull request carrying its canonical `links.self`. */
    function openPr(id: number, overrides: Partial<BitbucketPullRequest> = {}) {
        return {
            ...pr(id, 'ws/repo', '2026-09-01T00:00:00Z'),
            links: { self: { href: selfUrl(id) } },
            ...overrides,
        };
    }

    const idOf = (url: string) => Number(/\/pullrequests\/(\d+)\//.exec(url)?.[1]);
    const requestUrls = () =>
        vi.mocked(bbRequestModule.bbRequest).mock.calls.map(c => c[0] as string);

    beforeEach(() => {
        vi.mocked(bbRequestModule.bbRequest)
            .mockReset()
            .mockResolvedValue({ values: [] } as never);
        vi.mocked(bbRequestModule.bbPaginate)
            .mockReset()
            .mockImplementation(() => gen([]) as never);
    });

    it('requests statuses and conflicts under links.self', async () => {
        // links.self may point at another repository (pr mine, fork PRs).
        const other = openPr(7, {
            links: { self: { href: `${BASE}/repositories/w2/web/pullrequests/7` } },
        });
        await listPullRequestSignals([other]);
        expect(paginatedUrls()).toEqual([
            `${BASE}/repositories/w2/web/pullrequests/7/statuses?pagelen=100`,
        ]);
        expect(requestUrls()).toEqual([`${BASE}/repositories/w2/web/pullrequests/7/conflicts`]);
    });

    it('falls back to the destination full name, encoding each segment', async () => {
        const noLinks = pr(7, 'my ws/my repo', '2026-09-01T00:00:00Z');
        await listPullRequestSignals([noLinks]);
        const base = `${BASE}/repositories/my%20ws/my%20repo/pullrequests/7`;
        expect(paginatedUrls()).toEqual([`${base}/statuses?pagelen=100`]);
        expect(requestUrls()).toEqual([`${base}/conflicts`]);
    });

    it('records both signals as errors, without a request, when no URL is known', async () => {
        const noUrl = {
            ...pr(7, 'ws/repo', '2026-09-01T00:00:00Z'),
            destination: { branch: { name: 'main' } },
        };
        const [signals] = await listPullRequestSignals([noUrl]);
        expect(signals).toEqual({
            builds: { error: { message: 'pull request has no API URL' } },
            conflicts: { error: { message: 'pull request has no API URL' } },
        });
        expect(bbRequestModule.bbPaginate).not.toHaveBeenCalled();
        expect(bbRequestModule.bbRequest).not.toHaveBeenCalled();
    });

    it('yields null without any request for pull requests that are not OPEN', async () => {
        const closed = (['MERGED', 'DECLINED', 'SUPERSEDED'] as const).map((state, i) =>
            openPr(i + 1, { state }),
        );
        expect(await listPullRequestSignals(closed)).toEqual([null, null, null]);
        expect(bbRequestModule.bbPaginate).not.toHaveBeenCalled();
        expect(bbRequestModule.bbRequest).not.toHaveBeenCalled();
    });

    it('drains every statuses page and requests a single conflicts page', async () => {
        const statuses = [
            { key: 'a', state: 'SUCCESSFUL', commit: { hash: 'h1' } },
            { key: 'b', state: 'FAILED', commit: { hash: 'h0' } },
            { key: 'c', state: 'INPROGRESS', commit: { hash: 'h1' } },
        ];
        // bbPaginate yields across pages; the client must collect every value.
        vi.mocked(bbRequestModule.bbPaginate).mockImplementation(() => gen(statuses) as never);
        const conflictsPage = {
            values: [{ path: 'a.ts', scenario: 'content' }],
            next: `${selfUrl(1)}/conflicts?page=2`,
        };
        vi.mocked(bbRequestModule.bbRequest).mockResolvedValue(conflictsPage as never);

        const [signals] = await listPullRequestSignals([openPr(1)]);

        expect(signals).toEqual({
            builds: { value: statuses },
            conflicts: { value: conflictsPage },
        });
        const statusesUrl = new URL(paginatedUrls()[0] as string);
        expect(statusesUrl.pathname).toBe('/2.0/repositories/ws/repo/pullrequests/1/statuses');
        expect(statusesUrl.searchParams.get('pagelen')).toBe('100');
        // Conflicts: one request, its `next` never followed, never paginated.
        expect(requestUrls()).toEqual([`${selfUrl(1)}/conflicts`]);
        expect(paginatedUrls().some(u => u.includes('/conflicts'))).toBe(false);
    });

    it('captures a 403 on conflicts while statuses still resolve', async () => {
        const statuses = [{ key: 'a', state: 'SUCCESSFUL' }];
        vi.mocked(bbRequestModule.bbPaginate).mockImplementation(() => gen(statuses) as never);
        vi.mocked(bbRequestModule.bbRequest).mockRejectedValue(
            new AtlassianHttpError('Forbidden', 403),
        );

        const [signals] = await listPullRequestSignals([openPr(1)]);

        expect(signals).toEqual({
            builds: { value: statuses },
            conflicts: { error: { status: 403, message: 'Forbidden' } },
        });
    });

    it('captures network errors without an HTTP status', async () => {
        vi.mocked(bbRequestModule.bbPaginate).mockImplementation(
            () => failing(new TypeError('fetch failed')) as never,
        );
        vi.mocked(bbRequestModule.bbRequest).mockRejectedValue(new TypeError('fetch failed'));

        const [signals] = await listPullRequestSignals([openPr(1)]);

        expect(signals).toEqual({
            builds: { error: { message: 'fetch failed' } },
            conflicts: { error: { message: 'fetch failed' } },
        });
        expect(signals && 'error' in signals.builds && 'status' in signals.builds.error).toBe(
            false,
        );
    });

    it('returns one entry per pull request in input order', async () => {
        // Earlier pull requests answer later, so completion order is reversed.
        vi.mocked(bbRequestModule.bbPaginate).mockImplementation(((url: string) =>
            (async function* () {
                const id = idOf(url);
                await new Promise(resolve => setTimeout(resolve, (6 - id) * 3));
                yield { key: `build-${id}`, state: 'SUCCESSFUL' };
            })()) as never);
        const prs = [openPr(1), openPr(2, { state: 'MERGED' }), openPr(3), openPr(4), openPr(5)];

        const out = await listPullRequestSignals(prs);

        expect(out.map(s => (s && 'value' in s.builds ? s.builds.value[0]?.key : s))).toEqual([
            'build-1',
            null,
            'build-3',
            'build-4',
            'build-5',
        ]);
    });

    it('fetches at most 4 pull requests at once, each with its two requests in parallel', async () => {
        const inFlight = new Map<number, number>();
        let peakPrs = 0;
        let active = 0;
        let peakRequests = 0;
        async function track<T>(url: string, value: T): Promise<T> {
            const id = idOf(url);
            inFlight.set(id, (inFlight.get(id) ?? 0) + 1);
            active++;
            peakPrs = Math.max(peakPrs, inFlight.size);
            peakRequests = Math.max(peakRequests, active);
            await new Promise(resolve => setTimeout(resolve, 5));
            active--;
            const left = (inFlight.get(id) ?? 1) - 1;
            if (left === 0) inFlight.delete(id);
            else inFlight.set(id, left);
            return value;
        }
        vi.mocked(bbRequestModule.bbRequest).mockImplementation(((url: string) =>
            track(url, { values: [] })) as never);
        vi.mocked(bbRequestModule.bbPaginate).mockImplementation(((url: string) =>
            (async function* () {
                await track(url, undefined);
                yield* [];
            })()) as never);

        const out = await listPullRequestSignals(
            Array.from({ length: 10 }, (_, i) => openPr(i + 1)),
        );

        expect(out).toHaveLength(10);
        expect(peakPrs).toBe(4);
        expect(peakRequests).toBe(8);
        expect(requestUrls()).toHaveLength(10);
        expect(paginatedUrls()).toHaveLength(10);
    });

    it('issues only GET requests', async () => {
        await listPullRequestSignals([openPr(1), openPr(2)]);
        const calls = vi.mocked(bbRequestModule.bbRequest).mock.calls;
        expect(calls).toHaveLength(2);
        for (const call of calls) expect(call[1]?.method ?? 'GET').toBe('GET');
        // bbPaginate only ever GETs; it is handed no request options at all.
        for (const call of vi.mocked(bbRequestModule.bbPaginate).mock.calls) {
            expect(call).toHaveLength(1);
        }
    });
});

describe('pipeline schedules', () => {
    const SCHEDULES = `${REPO}/pipelines_config/schedules`;
    const ENCODED = '%7B3f163714-7dab-438e-80fa-b080fc239476%7D';

    beforeEach(() => {
        vi.mocked(bbRequestModule.bbRequest)
            .mockReset()
            .mockResolvedValue({} as never);
        vi.mocked(bbRequestModule.bbPaginate)
            .mockReset()
            .mockImplementation(() => gen([{ uuid: '{a}' }, { uuid: '{b}' }]) as never);
    });

    it('listSchedules drains the schedules endpoint', async () => {
        expect(await listSchedules('ws', 'repo')).toEqual([{ uuid: '{a}' }, { uuid: '{b}' }]);
        expect(bbRequestModule.bbPaginate).toHaveBeenCalledWith(`${SCHEDULES}/`);
    });

    it('createSchedule POSTs the schedule body', async () => {
        await createSchedule('ws', 'repo', {
            branch: 'main',
            cron: '0 0 2 * * ? *',
            selector: { type: 'custom', pattern: 'nightly' },
        });
        const [url, init] = vi.mocked(bbRequestModule.bbRequest).mock.calls[0];
        expect(url).toBe(`${SCHEDULES}/`);
        expect(init?.method).toBe('POST');
        expect(JSON.parse(init?.body as string)).toEqual({
            type: 'pipeline_schedule',
            enabled: true,
            cron_pattern: '0 0 2 * * ? *',
            target: {
                type: 'pipeline_ref_target',
                ref_type: 'branch',
                ref_name: 'main',
                selector: { type: 'custom', pattern: 'nightly' },
            },
        });
    });

    it('setScheduleEnabled PUTs only enabled, with the braces percent-encoded', async () => {
        await setScheduleEnabled('ws', 'repo', '3f163714-7dab-438e-80fa-b080fc239476', false);
        expect(bbRequestModule.bbRequest).toHaveBeenCalledWith(`${SCHEDULES}/${ENCODED}`, {
            method: 'PUT',
            body: '{"enabled":false}',
        });
    });

    it('deleteSchedule DELETEs a uuid given with its braces', async () => {
        await deleteSchedule('ws', 'repo', '{3f163714-7dab-438e-80fa-b080fc239476}');
        expect(bbRequestModule.bbRequest).toHaveBeenCalledWith(`${SCHEDULES}/${ENCODED}`, {
            method: 'DELETE',
        });
    });
});

describe('repository downloads', () => {
    const DOWNLOADS = `${REPO}/downloads`;

    beforeEach(() => {
        vi.mocked(bbRequestModule.bbRequest)
            .mockReset()
            .mockResolvedValue({} as never);
        vi.mocked(bbRequestModule.bbUpload).mockReset().mockResolvedValue(undefined);
        vi.mocked(bbRequestModule.bbPaginate)
            .mockReset()
            .mockImplementation(() => gen([{ name: 'a.zip', size: 1 }]) as never);
    });

    it('listDownloads drains the downloads endpoint', async () => {
        expect(await listDownloads('ws', 'repo')).toEqual([{ name: 'a.zip', size: 1 }]);
        expect(bbRequestModule.bbPaginate).toHaveBeenCalledWith(DOWNLOADS);
    });

    it('downloadUrl encodes the name as one path segment', () => {
        expect(downloadUrl('ws', 'repo', 'my report/#1?.zip')).toBe(
            `${DOWNLOADS}/my%20report%2F%231%3F.zip`,
        );
    });

    it('uploadDownload sends the file as a files field under the given name', async () => {
        const dir = mkdtempSync(join(tmpdir(), 'af-bb-upload-test-'));
        try {
            const path = join(dir, 'local.zip');
            writeFileSync(path, 'zip bytes');
            await uploadDownload('ws', 'repo', path, 'report-42.zip');

            const [url, form] = vi.mocked(bbRequestModule.bbUpload).mock.calls[0];
            expect(url).toBe(DOWNLOADS);
            const file = form.get('files') as File;
            expect(file.name).toBe('report-42.zip');
            expect(await file.text()).toBe('zip bytes');
            expect(form.getAll('files')).toHaveLength(1);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it('deleteDownload DELETEs the encoded name', async () => {
        await deleteDownload('ws', 'repo', 'a b.zip');
        expect(bbRequestModule.bbRequest).toHaveBeenCalledWith(`${DOWNLOADS}/a%20b.zip`, {
            method: 'DELETE',
        });
    });
});
