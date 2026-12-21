// cspell:words favourite lastmodified sitesearch
// The fields CQL knows. A query is CQL only when it starts with one of them, so plain words
// that merely hold an operator (`NODE_ENV=production`, `how to sign in (SSO)`) stay words.
const CQL_FIELDS = [
    'ancestor',
    'container',
    'content',
    'contributor',
    'created',
    'creator',
    'favorite',
    'favourite',
    'id',
    'label',
    'lastmodified',
    'macro',
    'mention',
    'parent',
    'sitesearch',
    'space',
    'text',
    'title',
    'type',
    'user',
    'watcher',
];

/**
 * The start of a CQL query: optional `(` and `NOT`, a known field (with a sub-field such as
 * `space.key` or `content.property[k].f`), then a comparison operator or `in (` / `not in (`.
 */
const CQL_START = new RegExp(
    String.raw`^[\s(]*(?:not\s+[\s(]*)?(?:${CQL_FIELDS.join('|')})(?:\.[\w[\]-]+)*` +
        String.raw`(?:\s*(?:!=|!~|<=|>=|=|~|<|>)|\s+(?:not\s+)?in\s*\()`,
    'i',
);

/** How `toCql` reads a query: as CQL, as plain words, or decided from its text. */
export type QueryMode = 'cql' | 'text' | 'auto';

/**
 * Turns the text given to `af confluence search` into CQL. A query that starts with a
 * CQL clause on a known field is returned unchanged; anything else is plain words and is
 * searched as `text ~ "<words>"`, with backslashes and double quotes escaped. `mode`
 * overrides the detection.
 */
export function toCql(query: string, mode: QueryMode = 'auto'): string {
    if (mode === 'cql' || (mode === 'auto' && CQL_START.test(query))) return query;
    const escaped = query.trim().replace(/[\\"]/g, '\\$&');
    return `text ~ "${escaped}"`;
}
