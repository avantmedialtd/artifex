// cspell:words endhl
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { formatAttachments, formatSearchResults } from './formatters.ts';
import type { ConfluenceAttachment, ConfluenceSearchResult } from './types.ts';

function attachment(id: string, title: string, fileSize: number): ConfluenceAttachment {
    return { id, status: 'current', title, mediaType: 'image/png', fileSize };
}

describe('formatAttachments', () => {
    it('shows each attachment ID, so one can be downloaded by it', () => {
        const out = formatAttachments('12345', {
            results: [
                attachment('att12345678', 'diagram.png', 38_612),
                attachment('att87654321', 'tiny.png', 512),
            ],
        });
        expect(out).toBe(
            [
                '# Attachments on page 12345 (2)',
                '',
                '| ID | Filename | Size | Type |',
                '|----|----------|------|------|',
                '| att12345678 | diagram.png | 37.7 KB | image/png |',
                '| att87654321 | tiny.png | 512 B | image/png |',
            ].join('\n'),
        );
    });

    it('says when there are none', () => {
        expect(formatAttachments('12345', { results: [] })).toBe(
            '# Attachments on page 12345 (0)\n\nNo attachments.',
        );
    });
});

describe('formatSearchResults', () => {
    const originalBase = process.env.ATLASSIAN_BASE_URL;

    beforeEach(() => {
        process.env.ATLASSIAN_BASE_URL = 'https://test.atlassian.net';
    });

    afterEach(() => {
        if (originalBase === undefined) delete process.env.ATLASSIAN_BASE_URL;
        else process.env.ATLASSIAN_BASE_URL = originalBase;
    });

    function rows(result: ConfluenceSearchResult): string[] {
        return formatSearchResults(result).split('\n').slice(4);
    }

    it('renders the id, type, link and excerpt of a page result', () => {
        const out = formatSearchResults({
            totalSize: 1,
            results: [
                {
                    content: {
                        id: '123',
                        type: 'page',
                        title: 'Runbook',
                        _links: { webui: '/spaces/DEV/pages/123/Runbook' },
                    },
                    excerpt: 'Restart the <b>service</b>',
                },
            ],
        });
        expect(out).toContain('Found 1 result(s)');
        expect(out).toContain('| 123 | page |');
        expect(out).toContain('https://test.atlassian.net/wiki/spaces/DEV/pages/123/Runbook');
        expect(out).toContain('| Restart the service |');
    });

    it('renders a space result that has no content', () => {
        const [row] = rows({
            totalSize: 1,
            results: [
                {
                    space: { key: 'DEV', name: 'Development' },
                    title: 'Development',
                    entityType: 'space',
                    url: '/spaces/DEV/overview',
                },
            ],
        });
        expect(row).toContain('| DEV | space |');
        expect(row).toContain('https://test.atlassian.net/wiki/spaces/DEV/overview');
        expect(row).toContain('| - |');
    });

    it('renders a result with no content, space or url without throwing', () => {
        const [row] = rows({ totalSize: 1, results: [{ entityType: 'user' }] });
        expect(row).toBe('| - | user | (untitled) | - |');
    });

    it('shows just the title when a url result has no base URL', () => {
        delete process.env.ATLASSIAN_BASE_URL;
        delete process.env.JIRA_BASE_URL;
        const [row] = rows({
            results: [{ title: 'Team', entityType: 'space', url: '/spaces/T/overview' }],
        });
        expect(row).toBe('| - | space | Team | - |');
    });

    it('keeps control characters in a url out of the hyperlink sequence', () => {
        const [space, page] = rows({
            results: [
                { title: 'Dev', entityType: 'space', url: '/spaces/X\u0007\u001b[2J' },
                {
                    content: {
                        id: '1',
                        type: 'page',
                        title: 'P',
                        _links: { webui: '/pages/1\u0007\u001b[2J' },
                    },
                },
            ],
        });
        expect(space).toContain('\x1b]8;;https://test.atlassian.net/wiki/spaces/X%07%1B[2J\x07');
        expect(page).toContain('\x1b]8;;https://test.atlassian.net/wiki/pages/1%07%1B[2J\x07');
    });

    it('cleans the id shown beside the title when there is no base URL', () => {
        delete process.env.ATLASSIAN_BASE_URL;
        delete process.env.JIRA_BASE_URL;
        const [row] = rows({
            results: [{ content: { id: '1\u001b[2J|', type: 'page', title: 'P' } }],
        });
        expect(row).toBe('| 1_[2J\\| | page | P (1_[2J\\|) | - |');
    });

    it('counts the results when totalSize is missing', () => {
        const out = formatSearchResults({ results: [{ title: 'A' }, { title: 'B' }] });
        expect(out).toContain('Found 2 result(s)');
        expect(out).not.toContain('Showing');
    });

    it('says how many are shown when there are more', () => {
        const out = formatSearchResults({ totalSize: 9, results: [{ title: 'A' }] });
        expect(out).toContain('*Showing 1 of 9 results*');
    });

    it('cleans markers, tags, entities and whitespace out of excerpts and titles', () => {
        const [row] = rows({
            totalSize: 1,
            results: [
                {
                    title: '@@@hl@@@Root@@@endhl@@@ | CA\u001b[31m',
                    excerpt:
                        'a &amp; b &lt;c&gt; &quot;d&quot; it&#39;s\n\n@@@hl@@@x@@@endhl@@@ | y\u001b',
                },
            ],
        });
        expect(row).toBe('| - | - | Root \\| CA_[31m | a & b <c> "d" it\'s x \\| y_ |');
    });

    it('truncates long titles and excerpts', () => {
        const [row] = rows({
            totalSize: 1,
            results: [{ title: 'T'.repeat(60), excerpt: 'e'.repeat(80) }],
        });
        expect(row).toBe(`| - | - | ${'T'.repeat(37)}... | ${'e'.repeat(50)} |`);
    });
});
