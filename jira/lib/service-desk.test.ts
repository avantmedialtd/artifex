import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// The Jira-wide field registry is the last resort of field resolution; it
// would read the cache directory and fetch the field catalog.
vi.mock('./fields/registry.ts', () => ({ buildRegistry: vi.fn() }));
vi.mock('../../utils/config.ts', async importOriginal => ({
    ...(await importOriginal<typeof import('../../utils/config.ts')>()),
    getJiraCustomFieldAliases: vi.fn(() => ({})),
}));

import {
    buildRequestFieldValues,
    createRequest,
    encodeRequestFieldValue,
    fieldTypeLabel,
    getRequestTypeFields,
    listRequestTypes,
    missingRequiredFields,
    resolveRequestField,
    resolveRequestType,
    resolveServiceDeskId,
    type RequestTypeField,
} from './service-desk.ts';
import { JiraApiError } from './client.ts';
import { buildRegistry } from './fields/registry.ts';
import { getJiraCustomFieldAliases } from '../../utils/config.ts';
import { textToAdf } from '../../atlassian/lib/adf.ts';

const BASE_URL = 'https://test.atlassian.net';
const API = `${BASE_URL}/rest/servicedeskapi`;

function json(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

const SUMMARY: RequestTypeField = {
    fieldId: 'summary',
    name: 'What is wrong?',
    required: true,
    jiraSchema: { type: 'string', system: 'summary' },
};
const IMPACT: RequestTypeField = {
    fieldId: 'customfield_10041',
    name: 'Impact',
    required: true,
    validValues: [
        { value: '10100', label: 'High' },
        { value: '10101', label: 'Low' },
    ],
    jiraSchema: {
        type: 'option',
        custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select',
    },
};
const URGENCY: RequestTypeField = {
    fieldId: 'customfield_10042',
    name: 'How urgent is it?',
    required: false,
    jiraSchema: { type: 'string' },
};
const FIELDS = [SUMMARY, IMPACT, URGENCY];

describe('service desk client', () => {
    const originalEnv = process.env;
    let fetchMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        process.env = {
            ...originalEnv,
            ATLASSIAN_BASE_URL: BASE_URL,
            ATLASSIAN_EMAIL: 'user@test.com',
            ATLASSIAN_API_TOKEN: 'tok',
        };
        fetchMock = vi.fn();
        vi.stubGlobal('fetch', fetchMock);
        vi.mocked(buildRegistry).mockReset();
        vi.mocked(buildRegistry).mockRejectedValue(new Error('offline'));
        vi.mocked(getJiraCustomFieldAliases).mockReturnValue({});
    });

    afterEach(() => {
        process.env = originalEnv;
        vi.unstubAllGlobals();
    });

    describe('resolveServiceDeskId', () => {
        it('uses bare digits as the ID without a request', async () => {
            expect(await resolveServiceDeskId('4')).toBe('4');
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('looks a project key up', async () => {
            fetchMock.mockResolvedValueOnce(json({ id: 4, projectKey: 'SD' }));

            expect(await resolveServiceDeskId('SD')).toBe('4');
            expect(String(fetchMock.mock.calls[0]![0])).toBe(`${API}/servicedesk/SD`);
        });

        it('reports the Service Desk API error message', async () => {
            fetchMock.mockResolvedValueOnce(
                json({ errorMessage: 'No service desk for NOPE', i18nErrorMessage: {} }, 404),
            );

            const failure = resolveServiceDeskId('NOPE');
            await expect(failure).rejects.toBeInstanceOf(JiraApiError);
            await expect(failure).rejects.toThrow('No service desk for NOPE');
        });
    });

    // The shape a project key that is no service desk gets, as seen on a live site.
    it('reports a list of Service Desk API errors', async () => {
        fetchMock.mockResolvedValueOnce(
            json(
                { errors: [{ errorMessage: "Invalid space key 'NOPE'" }], reasonCode: '404' },
                404,
            ),
        );

        await expect(resolveServiceDeskId('NOPE')).rejects.toThrow("Invalid space key 'NOPE'");
    });

    describe('listRequestTypes', () => {
        it('reads every page', async () => {
            fetchMock
                .mockResolvedValueOnce(
                    json({ isLastPage: false, values: [{ id: '1', name: 'A' }] }),
                )
                .mockResolvedValueOnce(
                    json({ isLastPage: true, values: [{ id: '2', name: 'B' }] }),
                );

            expect((await listRequestTypes('4')).map(t => t.name)).toEqual(['A', 'B']);
            expect(fetchMock.mock.calls.map(c => String(c[0]))).toEqual([
                `${API}/servicedesk/4/requesttype?start=0&limit=100`,
                `${API}/servicedesk/4/requesttype?start=1&limit=100`,
            ]);
        });

        it('stops on an empty page', async () => {
            fetchMock.mockResolvedValueOnce(json({ isLastPage: false, values: [] }));

            expect(await listRequestTypes('4')).toEqual([]);
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });
    });

    describe('resolveRequestType', () => {
        const page = {
            isLastPage: true,
            values: [
                { id: '25', name: 'Report an incident' },
                { id: '26', name: 'Get help' },
                { id: '27', name: 'Get Help' },
            ],
        };

        it('uses bare digits as the ID without a request', async () => {
            expect(await resolveRequestType('4', '25')).toEqual({ id: '25' });
            expect(fetchMock).not.toHaveBeenCalled();
        });

        it('matches a name ignoring case', async () => {
            fetchMock.mockResolvedValueOnce(json(page));

            expect(await resolveRequestType('4', 'report AN incident')).toEqual({
                id: '25',
                name: 'Report an incident',
            });
        });

        it('lists the request types when the name is unknown', async () => {
            fetchMock.mockResolvedValueOnce(json(page));

            await expect(resolveRequestType('4', 'Nope')).rejects.toThrow(
                'No request type "Nope" in service desk 4. Its request types: Report an incident (25), Get help (26), Get Help (27)',
            );
        });

        it('rejects a name that several request types share', async () => {
            fetchMock.mockResolvedValueOnce(json(page));

            await expect(resolveRequestType('4', 'get help')).rejects.toThrow(
                'Request type "get help" is ambiguous (IDs 26, 27)',
            );
        });
    });

    it('getRequestTypeFields reads the request type field list', async () => {
        fetchMock.mockResolvedValueOnce(json({ requestTypeFields: FIELDS }));

        expect(await getRequestTypeFields('4', '25')).toEqual(FIELDS);
        expect(String(fetchMock.mock.calls[0]![0])).toBe(
            `${API}/servicedesk/4/requesttype/25/field`,
        );
    });

    it('createRequest posts the IDs, the values and isAdfRequest', async () => {
        fetchMock.mockResolvedValueOnce(json({ issueId: '1', issueKey: 'SD-7' }, 201));

        const created = await createRequest('4', '25', { summary: 'VPN down' });

        expect(created.issueKey).toBe('SD-7');
        const [url, init] = fetchMock.mock.calls[0]!;
        expect(String(url)).toBe(`${API}/request`);
        expect((init as RequestInit).method).toBe('POST');
        expect(JSON.parse((init as RequestInit).body as string)).toEqual({
            serviceDeskId: '4',
            requestTypeId: '25',
            requestFieldValues: { summary: 'VPN down' },
            isAdfRequest: true,
        });
    });

    describe('resolveRequestField', () => {
        it('resolves a field ID, then a name ignoring case', async () => {
            expect(await resolveRequestField(FIELDS, 'customfield_10041')).toBe(IMPACT);
            expect(await resolveRequestField(FIELDS, 'impact')).toBe(IMPACT);
            expect(await resolveRequestField(FIELDS, 'How urgent is it?')).toBe(URGENCY);
            expect(buildRegistry).not.toHaveBeenCalled();
        });

        it('resolves an af.json alias', async () => {
            vi.mocked(getJiraCustomFieldAliases).mockReturnValue({
                urgency: { id: 'customfield_10042' },
            });

            expect(await resolveRequestField(FIELDS, 'Urgency')).toBe(URGENCY);
        });

        it('falls back to the Jira field name when the portal label differs', async () => {
            vi.mocked(buildRegistry).mockResolvedValue({
                resolve: (name: string) => {
                    if (name !== 'Urgency') throw new Error('unknown');
                    return { id: 'customfield_10042', name: 'Urgency', schemaType: 'option' };
                },
            } as never);

            expect(await resolveRequestField(FIELDS, 'Urgency')).toBe(URGENCY);
        });

        it('lists the fields when nothing matches', async () => {
            await expect(resolveRequestField(FIELDS, 'Color')).rejects.toThrow(
                'Unknown field "Color" for this request type. Its fields: What is wrong? (summary), Impact (customfield_10041), How urgent is it? (customfield_10042)',
            );
        });

        it('rejects a name two fields share', async () => {
            const twin = { ...URGENCY, fieldId: 'customfield_10099', name: 'impact' };

            await expect(resolveRequestField([...FIELDS, twin], 'Impact')).rejects.toThrow(
                'Field name "Impact" is ambiguous in this request type (customfield_10041, customfield_10099)',
            );
        });
    });

    describe('encodeRequestFieldValue', () => {
        const field = (
            jiraSchema: RequestTypeField['jiraSchema'],
            validValues?: RequestTypeField['validValues'],
        ): RequestTypeField => ({ fieldId: 'customfield_1', name: 'F', jiraSchema, validValues });

        it('sends the ID of a valid value matched by label or value', async () => {
            expect(await encodeRequestFieldValue(IMPACT, 'high')).toEqual({ id: '10100' });
            expect(await encodeRequestFieldValue(IMPACT, '10101')).toEqual({ id: '10101' });
        });

        it('rejects a value outside the valid values', async () => {
            await expect(encodeRequestFieldValue(IMPACT, 'Huge')).rejects.toThrow(
                '"Huge" is not a valid value for Impact (customfield_10041). Valid values: High, Low',
            );
        });

        it('maps each entry of a multi-select', async () => {
            const multi = field({ type: 'array', items: 'option' }, IMPACT.validValues);

            expect(await encodeRequestFieldValue(multi, 'Low, High')).toEqual([
                { id: '10101' },
                { id: '10100' },
            ]);
        });

        it('encodes priority, labels and components', async () => {
            const priority = field({ type: 'priority', system: 'priority' });
            const withList = field({ type: 'priority', system: 'priority' }, [
                { value: '2', label: 'High' },
            ]);
            const labels = field({ type: 'array', items: 'string', system: 'labels' });
            const components = field({ type: 'array', items: 'component' });

            expect(await encodeRequestFieldValue(priority, 'High')).toEqual({ name: 'High' });
            expect(await encodeRequestFieldValue(withList, 'High')).toEqual({ id: '2' });
            expect(await encodeRequestFieldValue(labels, 'a, b')).toEqual(['a', 'b']);
            expect(await encodeRequestFieldValue(components, 'API')).toEqual([{ name: 'API' }]);
        });

        it('converts a multi-line text field to ADF', async () => {
            const textarea = field({
                type: 'string',
                custom: 'com.atlassian.jira.plugin.system.customfieldtypes:textarea',
            });

            expect(await encodeRequestFieldValue(textarea, '**bold**')).toEqual(
                textToAdf('**bold**'),
            );
        });

        it('uses the custom field codec for the rest', async () => {
            expect(await encodeRequestFieldValue(field({ type: 'number' }), '5')).toBe(5);
            expect(await encodeRequestFieldValue(field({ type: 'string' }), 'x')).toBe('x');
            expect(await encodeRequestFieldValue(field({ type: 'option' }), 'Yes')).toEqual({
                value: 'Yes',
            });
        });
    });

    describe('buildRequestFieldValues', () => {
        it('combines summary, description, fields and raw JSON', async () => {
            const values = await buildRequestFieldValues(FIELDS, {
                summary: 'VPN down',
                description: 'Since **9am**',
                fieldPairs: ['Impact=High', 'customfield_10042=a=b'],
                fieldJson: '{"customfield_10050":{"id":"1"}}',
            });

            expect(values).toEqual({
                summary: 'VPN down',
                description: textToAdf('Since **9am**'),
                customfield_10041: { id: '10100' },
                customfield_10042: 'a=b',
                customfield_10050: { id: '1' },
            });
        });

        it('sets nothing for an absent summary and an empty description', async () => {
            expect(await buildRequestFieldValues(FIELDS, { description: '' })).toEqual({});
        });
    });

    it('missingRequiredFields names the required fields without a value', () => {
        expect(missingRequiredFields(FIELDS, { summary: 'X' })).toEqual([IMPACT]);
    });

    it('fieldTypeLabel names the type', () => {
        expect(fieldTypeLabel(IMPACT)).toBe('option');
        expect(fieldTypeLabel({ ...SUMMARY, jiraSchema: { type: 'priority' } })).toBe('priority');
        expect(
            fieldTypeLabel({ ...SUMMARY, jiraSchema: { type: 'array', items: 'attachment' } }),
        ).toBe('attachment-array');
        expect(
            fieldTypeLabel({ ...SUMMARY, jiraSchema: { type: 'string', system: 'description' } }),
        ).toBe('text (markdown)');
    });
});
