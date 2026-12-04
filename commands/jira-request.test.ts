import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// The Jira-wide field registry would read the cache directory and fetch the
// field catalog; the request type's own field list is enough here.
vi.mock('../jira/lib/fields/registry.ts', () => ({
    buildRegistry: vi.fn(async () => {
        throw new Error('registry must not be needed');
    }),
}));
vi.mock('../utils/config.ts', async importOriginal => ({
    ...(await importOriginal<typeof import('../utils/config.ts')>()),
    getJiraCustomFieldAliases: vi.fn(() => ({})),
}));

import { stripVTControlCharacters } from 'node:util';
import { handleJira, parseArgs } from './jira.ts';
import { defaultTextInputIo } from '../utils/text-input.ts';
import { textToAdf } from '../atlassian/lib/adf.ts';

const BASE_URL = 'https://test.atlassian.net';
const API = `${BASE_URL}/rest/servicedeskapi`;

const TYPES = [
    { id: '25', name: 'Report an incident', description: 'Something is | broken' },
    { id: '26', name: 'Get help' },
];
const FIELDS = [
    { fieldId: 'summary', name: 'Summary', required: true, jiraSchema: { type: 'string' } },
    {
        fieldId: 'customfield_10041',
        name: 'Impact',
        required: true,
        validValues: [
            { value: '10100', label: 'High' },
            { value: '10101', label: 'Low' },
        ],
        jiraSchema: { type: 'option' },
    },
];

describe('af jira request', () => {
    const originalEnv = process.env;
    let logs: string[];
    let errors: string[];
    let calls: { method: string; url: string; body?: unknown }[];
    // What POST /request answers; replaced by the tests that need a failure.
    let createResponse: () => Response;

    const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
        });
    const run = (...argv: string[]) => handleJira(['request', ...argv]);
    const stdout = () => stripVTControlCharacters(logs.join('\n'));
    const stderr = () => stripVTControlCharacters(errors.join('\n'));
    const posted = () => calls.find(c => c.method === 'POST')?.body as Record<string, any>;

    beforeEach(() => {
        process.env = {
            ...originalEnv,
            ATLASSIAN_BASE_URL: BASE_URL,
            ATLASSIAN_EMAIL: 'user@test.com',
            ATLASSIAN_API_TOKEN: 'tok',
        };
        calls = [];
        createResponse = () =>
            json(
                {
                    issueId: '1',
                    issueKey: 'SD-7',
                    _links: { web: `${BASE_URL}/servicedesk/customer/portal/4/SD-7` },
                },
                201,
            );
        vi.stubGlobal(
            'fetch',
            vi.fn(async (input: unknown, init: RequestInit = {}) => {
                const url = String(input);
                const method = init.method ?? 'GET';
                calls.push({
                    method,
                    url,
                    body: init.body ? JSON.parse(init.body as string) : undefined,
                });
                if (method === 'POST' && url === `${API}/request`) return createResponse();
                if (url === `${API}/servicedesk/SD`) return json({ id: '4', projectKey: 'SD' });
                if (url === `${API}/servicedesk/4/requesttype?start=0&limit=100`) {
                    return json({ isLastPage: true, values: TYPES });
                }
                if (url === `${API}/servicedesk/4/requesttype/25/field`) {
                    return json({ requestTypeFields: FIELDS });
                }
                throw new Error(`unexpected request: ${method} ${url}`);
            }),
        );

        logs = [];
        errors = [];
        vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
            logs.push(args.map(String).join(' '));
        });
        vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
            errors.push(args.map(String).join(' '));
        });
        vi.spyOn(defaultTextInputIo, 'stdinIsTTY').mockReturnValue(false);
        vi.spyOn(defaultTextInputIo, 'readStdin').mockImplementation(() => {
            throw new Error('stdin must not be read');
        });
    });

    afterEach(() => {
        process.env = originalEnv;
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    describe('create', () => {
        it('creates a request from IDs, with the description as ADF', async () => {
            expect(
                await run(
                    'create',
                    '--service-desk',
                    '4',
                    '--request-type',
                    '25',
                    '--summary',
                    'VPN down',
                    '--description',
                    'Since **9am**',
                ),
            ).toBe(0);

            // IDs need no lookup: only the field list is read before the POST.
            expect(calls.map(c => `${c.method} ${c.url}`)).toEqual([
                `GET ${API}/servicedesk/4/requesttype/25/field`,
                `POST ${API}/request`,
            ]);
            expect(posted()).toEqual({
                serviceDeskId: '4',
                requestTypeId: '25',
                requestFieldValues: {
                    summary: 'VPN down',
                    description: textToAdf('Since **9am**'),
                },
                isAdfRequest: true,
            });
            expect(stdout()).toContain('Created request');
            expect(stdout()).toContain('SD-7');
            expect(stdout()).toContain(`Portal: ${BASE_URL}/servicedesk/customer/portal/4/SD-7`);
        });

        it('resolves a project key, a request type name and a field value', async () => {
            expect(
                await run(
                    'create',
                    '--service-desk=SD',
                    '--request-type=report an incident',
                    '--summary=VPN down',
                    '--field',
                    'Impact=high',
                ),
            ).toBe(0);

            expect(posted().serviceDeskId).toBe('4');
            expect(posted().requestTypeId).toBe('25');
            expect(posted().requestFieldValues).toEqual({
                summary: 'VPN down',
                customfield_10041: { id: '10100' },
            });
        });

        it('reads the description from stdin', async () => {
            vi.mocked(defaultTextInputIo.readStdin).mockReturnValue('## Steps\n\n- one\n');

            expect(
                await run(
                    'create',
                    '--service-desk',
                    '4',
                    '--request-type',
                    '25',
                    '--summary',
                    'X',
                    '--description-file',
                    '-',
                ),
            ).toBe(0);
            expect(posted().requestFieldValues.description).toEqual(
                textToAdf('## Steps\n\n- one\n'),
            );
        });

        it('merges --field-json and prints the response with --json', async () => {
            expect(
                await run(
                    'create',
                    '--service-desk',
                    '4',
                    '--request-type',
                    '25',
                    '--summary',
                    'X',
                    '--field-json',
                    '{"customfield_10050":{"id":"1","child":{"id":"2"}}}',
                    '--json',
                ),
            ).toBe(0);
            expect(posted().requestFieldValues.customfield_10050).toEqual({
                id: '1',
                child: { id: '2' },
            });
            expect(JSON.parse(logs.join('\n')).issueKey).toBe('SD-7');
        });

        it('requires --service-desk and --request-type before any request', async () => {
            expect(await run('create', '--summary', 'X')).toBe(1);
            expect(stderr()).toContain('--service-desk and --request-type are required');
            expect(calls).toEqual([]);
        });

        it('rejects a malformed --field before any request', async () => {
            expect(
                await run(
                    'create',
                    '--service-desk',
                    'SD',
                    '--request-type',
                    '25',
                    '--field',
                    'broken',
                ),
            ).toBe(1);
            expect(stderr()).toContain('Invalid --field value "broken"');
            expect(calls).toEqual([]);
        });

        it.each([
            ['Impact=Huge', '"Huge" is not a valid value for Impact (customfield_10041)'],
            ['Color=red', 'Unknown field "Color" for this request type. Its fields: Summary'],
        ])('rejects --field %s without creating anything', async (pair, message) => {
            expect(
                await run(
                    'create',
                    '--service-desk',
                    '4',
                    '--request-type',
                    '25',
                    '--summary',
                    'X',
                    '--field',
                    pair,
                ),
            ).toBe(1);
            expect(stderr()).toContain(message);
            expect(posted()).toBeUndefined();
        });

        it('reports an unknown request type name with the known ones', async () => {
            expect(
                await run(
                    'create',
                    '--service-desk',
                    '4',
                    '--request-type',
                    'Nope',
                    '--summary',
                    'X',
                ),
            ).toBe(1);
            expect(stderr()).toContain('No request type "Nope" in service desk 4');
            expect(stderr()).toContain('Report an incident (25), Get help (26)');
            expect(posted()).toBeUndefined();
        });

        it('names the required fields not given when Jira answers 400', async () => {
            createResponse = () =>
                json({ errorMessage: 'Your request could not be created.' }, 400);

            expect(
                await run(
                    'create',
                    '--service-desk',
                    '4',
                    '--request-type',
                    '25',
                    '--summary',
                    'X',
                ),
            ).toBe(1);
            expect(stderr()).toContain('Your request could not be created.');
            expect(stderr()).toContain(
                'Required fields of this request type that were not given: Impact (customfield_10041)',
            );
        });

        it('adds no hint to an error that is not a 400', async () => {
            createResponse = () => json({ errorMessage: 'Forbidden for you' }, 403);

            expect(
                await run(
                    'create',
                    '--service-desk',
                    '4',
                    '--request-type',
                    '25',
                    '--summary',
                    'X',
                ),
            ).toBe(1);
            expect(stderr()).toContain('Forbidden for you');
            expect(stderr()).not.toContain('Required fields');
        });
    });

    describe('types and fields', () => {
        it('lists the request types of a service desk given by key', async () => {
            expect(await run('types', 'SD')).toBe(0);
            expect(stdout()).toContain('# Request Types for service desk SD (2)');
            expect(stdout()).toContain('| 25 | Report an incident | Something is \\| broken |');
            expect(stdout()).toContain('| 26 | Get help |  |');
        });

        it('prints the request types as JSON', async () => {
            expect(await run('types', '4', '--json')).toBe(0);
            expect(JSON.parse(logs.join('\n'))).toEqual(TYPES);
        });

        it('lists the fields of a request type given by name', async () => {
            expect(await run('fields', 'SD', 'Report an incident')).toBe(0);
            expect(stdout()).toContain(
                '# Fields of request type Report an incident in service desk SD (2)',
            );
            expect(stdout()).toContain('| summary | Summary | string | ✓ |  |');
            expect(stdout()).toContain('| customfield_10041 | Impact | option | ✓ | High, Low |');
        });

        it.each([
            [['types'], 'Service desk required'],
            [['fields', 'SD'], 'Service desk and request type required'],
            [[], 'request requires an action: create, types, or fields'],
            [['rename'], 'request requires an action: create, types, or fields'],
        ])('rejects %j before any request', async (argv, message) => {
            expect(await run(...argv)).toBe(1);
            expect(stderr()).toContain(message);
            expect(calls).toEqual([]);
        });
    });

    describe('strict checks', () => {
        const lines = (argv: string[]): string[] => {
            try {
                parseArgs(argv);
            } catch (err) {
                return (err as Error).message.split('\n');
            }
            return [];
        };

        it('accepts the documented options', () => {
            const line =
                'request create --service-desk 4 --request-type 25 --summary S --description d' +
                ' --description-file f --field a=b --field-json {} --json';
            expect(() => parseArgs(line.split(' '))).not.toThrow();
            expect(() => parseArgs(['request', 'types', 'SD', '--json'])).not.toThrow();
            expect(() => parseArgs(['request', 'fields', 'SD', '25', '--json'])).not.toThrow();
        });

        it('suggests --request-type for a truncated option', () => {
            expect(lines(['request', 'create', '--request-typ', '25'])).toEqual([
                "Unknown option --request-typ for 'af jira request create'. Did you mean --request-type?",
                'Accepted options: --service-desk, --request-type, --summary, --description, --description-file, --field, --field-json, --json',
                "Run 'af jira --help' for usage.",
            ]);
        });

        it('rejects an unquoted summary', async () => {
            expect(
                await run(
                    'create',
                    '--service-desk',
                    '4',
                    '--request-type',
                    '25',
                    '--summary',
                    'VPN',
                    'down',
                ),
            ).toBe(1);
            expect(stderr()).toContain(
                'Unexpected argument "down" for \'af jira request create\'.',
            );
            expect(calls).toEqual([]);
        });

        it.each([
            [['request', 'types', 'SD', 'extra'], "'af jira request types'"],
            [['request', 'fields', 'SD', '25', 'extra'], "'af jira request fields'"],
            [['request', 'types', 'SD', '--limit', '5'], "'af jira request types'"],
        ])('rejects %j', (argv, command) => {
            expect(lines(argv)[0]).toContain(command);
        });

        it('applies no rule to an unknown action', () => {
            expect(() => parseArgs(['request', 'rename', '--nope', 'x'])).not.toThrow();
        });
    });

    it('is documented in the Jira help', async () => {
        expect(await handleJira(['--help'])).toBe(0);
        for (const text of [
            'request create',
            'request types <service-desk>',
            'request fields <service-desk> <request-type>',
            '--service-desk <id|key>',
            '--request-type <id|name>',
            'without a\n  Customer Request Type',
        ]) {
            expect(stdout()).toContain(text);
        }
    });
});
