// cspell:words lastmodified
import { describe, expect, it } from 'vitest';
import { toCql } from './cql.ts';

describe('toCql', () => {
    it.each([
        'title ~ "certificate" AND type = page',
        'text ~ "ca_bundle"',
        'type=page',
        '(space = DEV OR space = OPS)',
        'label in ("a","b")',
        'label not in (x)',
        'creator = currentUser()',
        'space.key = DEV',
        'lastmodified >= now("-7d")',
        'type != blogpost',
        'title !~ draft',
        "title ~ 'Runbook'",
    ])('returns CQL unchanged: %s', query => {
        expect(toCql(query)).toBe(query);
    });

    it.each([
        ['Acme root CA', 'text ~ "Acme root CA"'],
        ['REQUESTS_CA_BUNDLE', 'text ~ "REQUESTS_CA_BUNDLE"'],
        ['TLS inspection', 'text ~ "TLS inspection"'],
        ["what's in the box", `text ~ "what's in the box"`],
        ['C++ templates', 'text ~ "C++ templates"'],
        ['a "quoted" word', 'text ~ "a \\"quoted\\" word"'],
        ['back\\slash', 'text ~ "back\\\\slash"'],
        ['  padded words  ', 'text ~ "padded words"'],
    ])('wraps plain words: %s', (query, expected) => {
        expect(toCql(query)).toBe(expected);
    });
});
