/**
 * A CQL clause: a field name, then a comparison operator or `in (` / `not in (`.
 * The field must not continue a longer word, so `what's in the box` is not a clause.
 */
const CQL_CLAUSE =
    /(?<![\w.[\]-])[A-Za-z][\w.[\]-]*(?:\s*(?:!=|!~|<=|>=|=|~|<|>)|\s+(?:not\s+)?in\s*\()/i;

/**
 * Turns the text given to `af confluence search` into CQL. A query that already
 * holds a CQL clause is returned unchanged; anything else is plain words and is
 * searched as `text ~ "<words>"`, with backslashes and double quotes escaped.
 */
export function toCql(query: string): string {
    const trimmed = query.trim();
    if (CQL_CLAUSE.test(trimmed)) return query;
    const escaped = trimmed.replace(/[\\"]/g, '\\$&');
    return `text ~ "${escaped}"`;
}
