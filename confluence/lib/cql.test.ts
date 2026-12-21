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
        'NOT type = page',
        '  (NOT (label in (a)) AND type = page)',
        'siteSearch ~ "runbook"',
        'content.property[status].value = "done"',
        'TITLE ~ upper',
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
        ['how to sign in (SSO)', 'text ~ "how to sign in (SSO)"'],
        ['what is in (the box)', 'text ~ "what is in (the box)"'],
        ['NODE_ENV=production', 'text ~ "NODE_ENV=production"'],
        ['edit ~/.npmrc', 'text ~ "edit ~/.npmrc"'],
        ['TLS >= 1.2', 'text ~ "TLS >= 1.2"'],
        ['<b>bold</b>', 'text ~ "<b>bold</b>"'],
        ['https://x.test/p?id=5', 'text ~ "https://x.test/p?id=5"'],
        ['foo->bar', 'text ~ "foo->bar"'],
        ['set the page title = x', 'text ~ "set the page title = x"'],
        ['subtitle = x', 'text ~ "subtitle = x"'],
        ['typeof x = y', 'text ~ "typeof x = y"'],
    ])('wraps plain words: %s', (query, expected) => {
        expect(toCql(query)).toBe(expected);
    });

    it('reads a query as CQL or as words when told to', () => {
        expect(toCql('myAppField = 5', 'cql')).toBe('myAppField = 5');
        expect(toCql('type = module', 'text')).toBe('text ~ "type = module"');
    });
});
