// Jira Service Management requests: the calls behind `af jira request`. A
// request created here gets its Customer Request Type, which a platform issue
// created in a service desk project (`af jira create`) does not.

import { requestServiceDesk } from './client.ts';
import { textToAdf } from '../../atlassian/lib/adf.ts';
import { getJiraCustomFieldAliases } from '../../utils/config.ts';
import { encode } from './fields/encoder.ts';
import { parseJsonFlag, parsePair } from './fields/resolve-flags.ts';
import { mapSchemaType } from './fields/schema.ts';
import type { JiraFieldSchema } from './fields/codec-types.ts';

export interface ServiceDesk {
    id: string;
    projectId?: string;
    projectName?: string;
    projectKey?: string;
}

export interface RequestType {
    id: string;
    name: string;
    description?: string;
    helpText?: string;
    issueTypeId?: string;
    serviceDeskId?: string;
}

export interface RequestTypeFieldValue {
    value?: string;
    label?: string;
    children?: RequestTypeFieldValue[];
}

export interface RequestTypeField {
    fieldId: string;
    name: string;
    description?: string;
    required?: boolean;
    validValues?: RequestTypeFieldValue[];
    jiraSchema?: JiraFieldSchema;
}

export interface CustomerRequest {
    issueId: string;
    issueKey: string;
    requestTypeId?: string;
    serviceDeskId?: string;
    _links?: { web?: string; self?: string; agent?: string };
}

/** What `--summary`, `--description`, `--field` and `--field-json` gave. */
export interface RequestFieldInputs {
    summary?: string;
    description?: string;
    fieldPairs?: string[];
    fieldJson?: string;
}

interface Page<T> {
    values?: T[];
    isLastPage?: boolean;
}

const PAGE_SIZE = 100;
const ID_PATTERN = /^\d+$/;

/** Every value of a Service Desk API list, which is paged with `start` and `limit`. */
async function allValues<T>(endpoint: string): Promise<T[]> {
    const all: T[] = [];
    for (;;) {
        const page = await requestServiceDesk<Page<T>>(
            `${endpoint}?start=${all.length}&limit=${PAGE_SIZE}`,
        );
        const values = page.values ?? [];
        all.push(...values);
        // An empty page ends the loop even when the flag is missing or wrong.
        if (page.isLastPage !== false || values.length === 0) return all;
    }
}

/**
 * The service desk ID for a reference: bare digits are the ID itself, anything
 * else is a project key, which `GET /servicedesk/{key}` accepts.
 */
export async function resolveServiceDeskId(reference: string): Promise<string> {
    const ref = reference.trim();
    if (ID_PATTERN.test(ref)) return ref;
    const desk = await requestServiceDesk<ServiceDesk>(`/servicedesk/${encodeURIComponent(ref)}`);
    if (desk.id === undefined || desk.id === null) {
        throw new Error(`No service desk found for "${reference}"`);
    }
    return String(desk.id);
}

export async function listRequestTypes(serviceDeskId: string): Promise<RequestType[]> {
    return allValues<RequestType>(`/servicedesk/${encodeURIComponent(serviceDeskId)}/requesttype`);
}

/**
 * The request type for a reference: bare digits are its ID (no request is made,
 * so the name stays unknown); anything else is its name, case ignored.
 */
export async function resolveRequestType(
    serviceDeskId: string,
    reference: string,
): Promise<{ id: string; name?: string }> {
    const ref = reference.trim();
    if (ID_PATTERN.test(ref)) return { id: ref };

    const types = await listRequestTypes(serviceDeskId);
    const matches = types.filter(t => t.name.trim().toLowerCase() === ref.toLowerCase());
    if (matches.length === 1) return { id: String(matches[0]!.id), name: matches[0]!.name };
    if (matches.length > 1) {
        const ids = matches.map(t => t.id).join(', ');
        throw new Error(
            `Request type "${reference}" is ambiguous (IDs ${ids}). Use --request-type with an ID.`,
        );
    }
    const names = types.map(t => `${t.name} (${t.id})`).join(', ');
    throw new Error(
        `No request type "${reference}" in service desk ${serviceDeskId}.` +
            (names ? ` Its request types: ${names}` : ' It has no request types you can see.'),
    );
}

export async function getRequestTypeFields(
    serviceDeskId: string,
    requestTypeId: string,
): Promise<RequestTypeField[]> {
    const response = await requestServiceDesk<{ requestTypeFields?: RequestTypeField[] }>(
        `/servicedesk/${encodeURIComponent(serviceDeskId)}/requesttype/${encodeURIComponent(requestTypeId)}/field`,
    );
    return response.requestTypeFields ?? [];
}

/**
 * Creates the request. Rich text values are ADF, so `isAdfRequest` is always
 * set (Atlassian marks the flag experimental).
 */
export async function createRequest(
    serviceDeskId: string,
    requestTypeId: string,
    requestFieldValues: Record<string, unknown>,
): Promise<CustomerRequest> {
    return requestServiceDesk<CustomerRequest>('/request', {
        method: 'POST',
        body: JSON.stringify({
            serviceDeskId,
            requestTypeId,
            requestFieldValues,
            isAdfRequest: true,
        }),
    });
}

/** `Impact (customfield_10041)`, for messages. */
export function describeField(field: RequestTypeField): string {
    return `${field.name} (${field.fieldId})`;
}

/** A short type name for the fields table: the codec's type, or Jira's own. */
export function fieldTypeLabel(field: RequestTypeField): string {
    const schema = field.jiraSchema;
    if (!schema) return '';
    const mapped = mapSchemaType(schema);
    if (mapped !== 'unknown') return isTextArea(schema) ? 'text (markdown)' : mapped;
    return schema.type === 'array' ? `${schema.items ?? 'unknown'}-array` : schema.type;
}

function isTextArea(schema: JiraFieldSchema | undefined): boolean {
    return schema?.system === 'description' || Boolean(schema?.custom?.endsWith(':textarea'));
}

function splitList(raw: string): string[] {
    return raw
        .split(',')
        .map(s => s.trim())
        .filter(s => s.length > 0);
}

/**
 * Resolves a `--field` name to a field of the request type: its ID, an af.json
 * alias, its name in the request type (the portal label), and last the Jira
 * field name through the field registry, which may fetch the field catalog.
 */
export async function resolveRequestField(
    fields: RequestTypeField[],
    reference: string,
): Promise<RequestTypeField> {
    const ref = reference.trim();
    const byId = (id: string) => fields.find(f => f.fieldId === id);

    const direct = byId(ref);
    if (direct) return direct;

    const alias = Object.entries(getJiraCustomFieldAliases()).find(
        ([name]) => name.toLowerCase() === ref.toLowerCase(),
    );
    const aliased = alias && byId(alias[1].id);
    if (aliased) return aliased;

    const named = fields.filter(f => f.name.trim().toLowerCase() === ref.toLowerCase());
    if (named.length === 1) return named[0]!;
    if (named.length > 1) {
        throw new Error(
            `Field name "${reference}" is ambiguous in this request type (${named.map(f => f.fieldId).join(', ')}). Use the field ID.`,
        );
    }

    const viaRegistry = await jiraFieldId(ref);
    const registered = viaRegistry && byId(viaRegistry);
    if (registered) return registered;

    const known = fields.map(describeField).join(', ');
    throw new Error(
        `Unknown field "${reference}" for this request type.` +
            (known ? ` Its fields: ${known}` : ' It has no fields you can set.'),
    );
}

// The Jira-wide field ID for a display name, or undefined. The registry is a
// last resort, so a lookup that fails (ambiguous, unknown, offline) only means
// the name stays unresolved.
async function jiraFieldId(reference: string): Promise<string | undefined> {
    try {
        const { buildRegistry } = await import('./fields/registry.ts');
        return (await buildRegistry()).resolve(reference).id;
    } catch {
        return undefined;
    }
}

/** Encodes one `--field` value in the format the field's schema needs. */
export async function encodeRequestFieldValue(
    field: RequestTypeField,
    raw: string,
): Promise<unknown> {
    if (raw === '') return null;

    const schema = field.jiraSchema;
    const isArray = schema?.type === 'array';
    const itemType = isArray ? schema?.items : schema?.type;
    const valid = field.validValues ?? [];

    // A fixed list: accept the label or the value, and send the option's ID.
    if (valid.length > 0 && (itemType === 'option' || itemType === 'priority')) {
        const pick = (text: string): { id: string } => {
            const wanted = text.toLowerCase();
            const hit =
                valid.find(v => v.label?.trim().toLowerCase() === wanted) ??
                valid.find(v => v.value?.toLowerCase() === wanted);
            if (hit?.value === undefined) {
                const labels = valid.map(v => v.label ?? v.value ?? '').join(', ');
                throw new Error(
                    `"${text}" is not a valid value for ${describeField(field)}. Valid values: ${labels}`,
                );
            }
            return { id: hit.value };
        };
        return isArray ? splitList(raw).map(pick) : pick(raw.trim());
    }

    if (!isArray && itemType === 'priority') return { name: raw };
    if (isArray && itemType === 'string') return splitList(raw);
    if (isArray && itemType === 'component') return splitList(raw).map(name => ({ name }));
    if (isTextArea(schema)) return textToAdf(raw);

    return encode({ id: field.fieldId, name: field.name, schemaType: mapSchemaType(schema) }, raw);
}

/**
 * Builds `requestFieldValues`: the summary, the description as ADF, each
 * `--field` resolved and encoded, and `--field-json` merged last as it is.
 */
export async function buildRequestFieldValues(
    fields: RequestTypeField[],
    inputs: RequestFieldInputs,
): Promise<Record<string, unknown>> {
    const values: Record<string, unknown> = {};
    if (inputs.summary !== undefined) values.summary = inputs.summary;
    if (inputs.description) values.description = textToAdf(inputs.description);

    for (const pair of inputs.fieldPairs ?? []) {
        const { name, raw } = parsePair(pair);
        const field = await resolveRequestField(fields, name);
        values[field.fieldId] = await encodeRequestFieldValue(field, raw);
    }

    Object.assign(values, parseJsonFlag(inputs.fieldJson));
    return values;
}

/** The required fields of the request type that `values` does not set. */
export function missingRequiredFields(
    fields: RequestTypeField[],
    values: Record<string, unknown>,
): RequestTypeField[] {
    return fields.filter(f => f.required && !(f.fieldId in values));
}
