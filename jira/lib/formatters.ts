import type {
    JiraIssue,
    JiraProject,
    JiraIssueType,
    JiraTransition,
    JiraComment,
    JiraSearchResult,
    JiraVersion,
    JiraRemoteLink,
    JiraEditMetaResponse,
    JiraWorklog,
    JiraBoard,
    JiraSprint,
    JiraAttachment,
} from './types.ts';
import { adfToText } from './client.ts';
import { peekCredential } from '../../utils/credentials.ts';
import { link } from '../../utils/output.ts';
import { formatBytes } from '../../utils/format-bytes.ts';
import type { CustomFieldDef } from './fields/codec-types.ts';
import { decode } from './fields/decoder.ts';
import { fieldTypeLabel, type RequestType, type RequestTypeField } from './service-desk.ts';

// Jira URL helpers - supports ATLASSIAN_BASE_URL with JIRA_BASE_URL fallback
function getBaseUrl(): string {
    return peekCredential('atlassian', 'baseUrl')?.replace(/\/$/, '') ?? '';
}

export function issueLink(issueKey: string): string {
    const baseUrl = getBaseUrl();
    if (!baseUrl) return issueKey;
    return link(issueKey, `${baseUrl}/browse/${issueKey}`);
}

function projectLink(projectKey: string): string {
    const baseUrl = getBaseUrl();
    if (!baseUrl) return projectKey;
    return link(projectKey, `${baseUrl}/jira/software/projects/${projectKey}/boards`);
}

// Output helper
export function output(data: unknown, asJson: boolean): void {
    if (asJson) {
        console.log(JSON.stringify(data, null, 2));
    } else {
        console.log(data);
    }
}

// Date formatting
function formatDate(dateStr: string): string {
    return new Date(dateStr).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

// Single issue to markdown
export function formatIssue(
    issue: JiraIssue,
    remoteLinks?: JiraRemoteLink[],
    customFields?: CustomFieldDef[],
): string {
    const f = issue.fields;
    const lines: string[] = [];

    lines.push(`# ${issueLink(issue.key)}: ${f.summary}`);
    lines.push('');
    lines.push(`| Field | Value |`);
    lines.push(`|-------|-------|`);
    lines.push(`| Status | ${f.status.name} |`);
    lines.push(`| Type | ${f.issuetype.name} |`);
    if (f.priority) {
        lines.push(`| Priority | ${f.priority.name} |`);
    }
    lines.push(`| Assignee | ${f.assignee?.displayName ?? 'Unassigned'} |`);
    lines.push(`| Reporter | ${f.reporter?.displayName ?? 'Unknown'} |`);
    lines.push(`| Project | ${f.project.name} (${f.project.key}) |`);
    lines.push(`| Created | ${formatDate(f.created)} |`);
    lines.push(`| Updated | ${formatDate(f.updated)} |`);

    if (f.labels?.length) {
        lines.push(`| Labels | ${f.labels.join(', ')} |`);
    }

    if (f.parent) {
        lines.push(`| Parent | ${issueLink(f.parent.key)}: ${f.parent.fields.summary} |`);
    }

    // Time tracking
    if (f.timetracking) {
        const tt = f.timetracking;
        if (tt.originalEstimate || tt.remainingEstimate || tt.timeSpent) {
            const parts: string[] = [];
            if (tt.originalEstimate) parts.push(`Original: ${tt.originalEstimate}`);
            if (tt.remainingEstimate) parts.push(`Remaining: ${tt.remainingEstimate}`);
            if (tt.timeSpent) parts.push(`Spent: ${tt.timeSpent}`);
            lines.push(`| Estimate | ${parts.join(' / ')} |`);
        }
    }

    // Fix Versions
    if (f.fixVersions?.length) {
        lines.push(`| Fix Versions | ${f.fixVersions.map(v => v.name).join(', ')} |`);
    }

    // Affected Versions (stored as 'versions' in API)
    if (f.versions?.length) {
        lines.push(`| Affected Versions | ${f.versions.map(v => v.name).join(', ')} |`);
    }

    // Description
    const description = adfToText(f.description);
    if (description) {
        lines.push('');
        lines.push('## Description');
        lines.push('');
        lines.push(description);
    }

    // Subtasks
    if (f.subtasks?.length) {
        lines.push('');
        lines.push('## Subtasks');
        lines.push('');
        for (const subtask of f.subtasks) {
            const status = subtask.fields.status.name;
            const checkbox = status.toLowerCase() === 'done' ? '[x]' : '[ ]';
            lines.push(
                `- ${checkbox} **${issueLink(subtask.key)}**: ${subtask.fields.summary} (${status})`,
            );
        }
    }

    // Linked Issues
    if (f.issuelinks?.length) {
        lines.push('');
        lines.push('## Linked Issues');
        lines.push('');
        for (const il of f.issuelinks) {
            if (il.outwardIssue) {
                const oi = il.outwardIssue;
                lines.push(
                    `- **${il.type.outward}** ${issueLink(oi.key)}: ${oi.fields.summary} (${oi.fields.status.name})`,
                );
            }
            if (il.inwardIssue) {
                const ii = il.inwardIssue;
                lines.push(
                    `- **${il.type.inward}** ${issueLink(ii.key)}: ${ii.fields.summary} (${ii.fields.status.name})`,
                );
            }
        }
    }

    // Remote Links
    if (remoteLinks?.length) {
        lines.push('');
        lines.push('## Remote Links');
        lines.push('');
        for (const rl of remoteLinks) {
            lines.push(`- ${rl.object.title} — ${rl.object.url}`);
        }
    }

    // Attachments, from the issue response itself (`fields=*all` includes them)
    if (f.attachment?.length) {
        lines.push('');
        lines.push(`## Attachments (${f.attachment.length})`);
        lines.push('');
        lines.push(formatAttachmentTable(f.attachment));
        lines.push('');
        lines.push(
            `Download: \`af jira download ${issue.key}\` (or by ID: \`af jira download <id>\`)`,
        );
    }

    // Custom Fields
    if (customFields?.length) {
        const rows: Array<[string, string]> = [];
        for (const def of customFields) {
            const value = (f as Record<string, unknown>)[def.id];
            if (value === null || value === undefined) continue;
            if (Array.isArray(value) && value.length === 0) continue;
            const label = def.alias ?? def.name;
            rows.push([label, decode(def, value)]);
        }
        if (rows.length > 0) {
            lines.push('');
            lines.push('## Custom Fields');
            lines.push('');
            lines.push(`| Field | Value |`);
            lines.push(`|-------|-------|`);
            for (const [label, value] of rows) {
                lines.push(`| ${label} | ${value} |`);
            }
        }
    }

    // Comments
    if (f.comment?.comments.length) {
        lines.push('');
        lines.push(`## Comments (${f.comment.total})`);
        for (const comment of f.comment.comments) {
            lines.push('');
            lines.push(`### ${comment.author.displayName} - ${formatDate(comment.created)}`);
            lines.push('');
            lines.push(adfToText(comment.body));
        }
    }

    return lines.join('\n');
}

// Issue list to markdown table
export function formatIssueList(result: JiraSearchResult, extraFields?: CustomFieldDef[]): string {
    const lines: string[] = [];

    // Handle both old (total) and new (isLast) API response formats
    const count = result.total ?? result.issues.length;
    lines.push(`Found ${count} issue(s)`);
    lines.push('');

    if (result.issues.length === 0) {
        return lines.join('\n');
    }

    const extraHeaders = (extraFields ?? []).map(d => d.alias ?? d.name);
    const baseHeader = `| Key | Type | Status | Summary | Assignee | Estimate |`;
    const baseSep = `|-----|------|--------|---------|----------|----------|`;
    if (extraHeaders.length > 0) {
        lines.push(baseHeader + ' ' + extraHeaders.map(h => `${h} |`).join(' '));
        lines.push(baseSep + ' ' + extraHeaders.map(() => '-----|').join(' '));
    } else {
        lines.push(baseHeader);
        lines.push(baseSep);
    }

    for (const issue of result.issues) {
        const f = issue.fields;
        const assignee = f.assignee?.displayName ?? 'Unassigned';
        // Truncate summary if too long
        const summary = f.summary.length > 50 ? f.summary.slice(0, 47) + '...' : f.summary;
        const estimate =
            f.timetracking?.remainingEstimate ?? f.timetracking?.originalEstimate ?? '-';
        const base = `| ${issueLink(issue.key)} | ${f.issuetype.name} | ${f.status.name} | ${summary} | ${assignee} | ${estimate} |`;
        if (extraFields && extraFields.length > 0) {
            const extras = extraFields
                .map(def => {
                    const v = (f as Record<string, unknown>)[def.id];
                    if (v === null || v === undefined) return '-';
                    return decode(def, v) || '-';
                })
                .map(s => ` ${s} |`)
                .join('');
            lines.push(base + extras);
        } else {
            lines.push(base);
        }
    }

    // Show pagination info if there are more results
    if (result.total !== undefined && result.total > result.issues.length) {
        lines.push('');
        lines.push(`*Showing ${result.issues.length} of ${result.total} results*`);
    } else if (result.isLast === false) {
        lines.push('');
        lines.push(`*More results available*`);
    }

    return lines.join('\n');
}

// Custom fields table (for `af jira fields`)
export function formatFields(
    fields: CustomFieldDef[],
    options: { verbose?: boolean; scoped?: boolean } = {},
): string {
    const lines: string[] = [];
    const count = fields.length;
    lines.push(`Found ${count} custom field(s)`);
    lines.push('');

    if (count === 0) return lines.join('\n');

    const header = options.scoped
        ? `| Alias | ID | Name | Type | Required | Allowed Values |`
        : `| Alias | ID | Name | Type |`;
    const sep = options.scoped
        ? `|-------|----|------|------|----------|----------------|`
        : `|-------|----|------|------|`;
    lines.push(header);
    lines.push(sep);

    const sorted = [...fields].sort((a, b) => a.name.localeCompare(b.name));
    for (const f of sorted) {
        const alias = f.alias ?? '';
        const row = options.scoped
            ? `| ${alias} | ${f.id} | ${f.name} | ${f.schemaType} | ${f.required ? '✓' : ''} | ${f.allowedValues?.join(', ') ?? ''} |`
            : `| ${alias} | ${f.id} | ${f.name} | ${f.schemaType} |`;
        lines.push(row);
    }

    if (options.verbose) {
        lines.push('');
        lines.push('## Raw entries');
        lines.push('');
        lines.push('```json');
        lines.push(JSON.stringify(sorted, null, 2));
        lines.push('```');
    }

    return lines.join('\n');
}

// Projects list to markdown
export function formatProjects(projects: JiraProject[]): string {
    const lines: string[] = [];

    lines.push(`# Projects (${projects.length})`);
    lines.push('');
    lines.push(`| Key | Name | Type |`);
    lines.push(`|-----|------|------|`);

    for (const project of projects) {
        lines.push(`| ${projectLink(project.key)} | ${project.name} | ${project.projectTypeKey} |`);
    }

    return lines.join('\n');
}

// Issue types to markdown
export function formatIssueTypes(projectKey: string, types: JiraIssueType[]): string {
    const lines: string[] = [];

    lines.push(`# Issue Types for ${projectKey}`);
    lines.push('');
    lines.push(`| Name | Subtask | Description |`);
    lines.push(`|------|---------|-------------|`);

    for (const type of types) {
        const desc = type.description?.slice(0, 50) ?? '';
        lines.push(`| ${type.name} | ${type.subtask ? 'Yes' : 'No'} | ${desc} |`);
    }

    return lines.join('\n');
}

// Transitions to markdown
export function formatTransitions(issueKey: string, transitions: JiraTransition[]): string {
    const lines: string[] = [];

    lines.push(`# Available Transitions for ${issueLink(issueKey)}`);
    lines.push('');

    if (transitions.length === 0) {
        lines.push('No transitions available.');
        return lines.join('\n');
    }

    // When fetched with screen expansion, surface which transitions present a
    // screen and which fields they require so callers know what to supply.
    const hasScreenInfo = transitions.some(
        t => t.fields !== undefined || t.hasScreen !== undefined,
    );

    if (hasScreenInfo) {
        lines.push(`| Transition | Target Status | Screen | Required Fields |`);
        lines.push(`|------------|---------------|--------|-----------------|`);
        for (const t of transitions) {
            const fields = t.fields ?? {};
            const required = Object.entries(fields)
                .filter(([, meta]) => meta.required)
                .map(([id, meta]) => meta.name || id);
            const screen = t.hasScreen || Object.keys(fields).length > 0 ? 'Yes' : 'No';
            lines.push(`| ${t.name} | ${t.to.name} | ${screen} | ${required.join(', ') || '-'} |`);
        }
        return lines.join('\n');
    }

    lines.push(`| Transition | Target Status |`);
    lines.push(`|------------|---------------|`);

    for (const t of transitions) {
        lines.push(`| ${t.name} | ${t.to.name} |`);
    }

    return lines.join('\n');
}

// Comments to markdown
export function formatComments(issueKey: string, comments: JiraComment[]): string {
    const lines: string[] = [];

    lines.push(`# Comments on ${issueLink(issueKey)} (${comments.length})`);

    if (comments.length === 0) {
        lines.push('');
        lines.push('No comments.');
        return lines.join('\n');
    }

    for (const comment of comments) {
        lines.push('');
        lines.push(`## ${comment.author.displayName} - ${formatDate(comment.created)}`);
        lines.push('');
        lines.push(adfToText(comment.body));
    }

    return lines.join('\n');
}

// Attachments to markdown
export function formatAttachments(issueKey: string, attachments: JiraAttachment[]): string {
    const lines: string[] = [];

    lines.push(`# Attachments added to ${issueLink(issueKey)}`);
    lines.push('');

    if (attachments.length === 0) {
        lines.push('No attachments added.');
        return lines.join('\n');
    }

    lines.push(`| Filename | Size | Type |`);
    lines.push(`|----------|------|------|`);

    for (const att of attachments) {
        lines.push(`| ${att.filename} | ${formatBytes(att.size)} | ${att.mimeType} |`);
    }

    return lines.join('\n');
}

// An issue's attachments as a markdown table: ID, Filename, Size, Type and
// Added (the date and the author). Filenames and types are untrusted, so they
// go through tableCell.
export function formatAttachmentTable(attachments: JiraAttachment[]): string {
    const lines: string[] = [];
    lines.push(`| ID | Filename | Size | Type | Added |`);
    lines.push(`|----|----------|------|------|-------|`);
    for (const att of attachments) {
        const author = att.author?.displayName;
        const added = author ? `${formatDate(att.created)} by ${author}` : formatDate(att.created);
        lines.push(
            `| ${att.id} | ${tableCell(att.filename)} | ${formatBytes(att.size)} | ${tableCell(att.mimeType)} | ${tableCell(added)} |`,
        );
    }
    return lines.join('\n');
}

// `af jira attachments <key>`
export function formatAttachmentList(issueKey: string, attachments: JiraAttachment[]): string {
    const lines: string[] = [];

    lines.push(`# Attachments on ${issueLink(issueKey)} (${attachments.length})`);
    lines.push('');

    if (attachments.length === 0) {
        lines.push('No attachments.');
        return lines.join('\n');
    }

    lines.push(formatAttachmentTable(attachments));
    return lines.join('\n');
}

// A table cell for untrusted text: control characters (a line break among them)
// display as `_`, and pipes are escaped, so the text cannot break the table.
function tableCell(text: string): string {
    let cell = '';
    for (const char of text) {
        const code = char.charCodeAt(0);
        cell += code < 0x20 || code === 0x7f ? '_' : char;
    }
    return escapePipe(cell);
}

// Remote links list to markdown
export function formatRemoteLinks(issueKey: string, links: JiraRemoteLink[]): string {
    const lines: string[] = [];

    lines.push(`# Remote Links on ${issueLink(issueKey)} (${links.length})`);
    lines.push('');

    if (links.length === 0) {
        lines.push('No remote links.');
        return lines.join('\n');
    }

    lines.push(`| ID | Title | URL |`);
    lines.push(`|----|-------|-----|`);

    for (const rl of links) {
        lines.push(`| ${rl.id} | ${rl.object.title} | ${rl.object.url} |`);
    }

    return lines.join('\n');
}

// Success message
export function formatSuccess(message: string): string {
    return `**Success:** ${message}`;
}

// Extract a human label from an allowed-value entry ({name}|{value}|{id}|string).
function allowedValueLabel(v: unknown): string {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'object') {
        const o = v as Record<string, unknown>;
        return String(o.name ?? o.value ?? o.id ?? '');
    }
    return String(v);
}

// Edit metadata to markdown (the editable-fields twin of `af jira fields`)
export function formatEditMeta(issueKey: string, meta: JiraEditMetaResponse): string {
    const lines: string[] = [];
    const entries = Object.entries(meta.fields);

    lines.push(`# Editable Fields for ${issueLink(issueKey)} (${entries.length})`);
    lines.push('');

    if (entries.length === 0) {
        lines.push('No editable fields.');
        return lines.join('\n');
    }

    lines.push(`| ID | Name | Required | Allowed Values |`);
    lines.push(`|----|------|----------|----------------|`);

    const sorted = entries.sort((a, b) => a[1].name.localeCompare(b[1].name));
    for (const [id, f] of sorted) {
        const allowed = Array.isArray(f.allowedValues)
            ? f.allowedValues
                  .map(v => allowedValueLabel(v))
                  .filter(Boolean)
                  .slice(0, 6)
                  .join(', ')
            : '';
        lines.push(`| ${id} | ${f.name} | ${f.required ? '✓' : ''} | ${allowed} |`);
    }

    return lines.join('\n');
}

// A `|` ends a markdown table cell unless a backslash escapes it, so every pipe
// not escaped yet gets one (as escapePipe in bitbucket/lib/formatters.ts does).
// Pipes adfToText already escaped, as in its table cells, are left as they are:
// another backslash would escape the backslash instead and end the cell.
function escapePipe(text: string): string {
    return text.replace(/(\\*)\|/g, (pipe, backslashes: string) =>
        backslashes.length % 2 === 0 ? `${backslashes}\\|` : pipe,
    );
}

// Worklogs to markdown
export function formatWorklogs(issueKey: string, worklogs: JiraWorklog[]): string {
    const lines: string[] = [];

    lines.push(`# Worklogs on ${issueLink(issueKey)} (${worklogs.length})`);
    lines.push('');

    if (worklogs.length === 0) {
        lines.push('No worklogs.');
        return lines.join('\n');
    }

    lines.push(`| ID | Author | Time Spent | Started | Comment |`);
    lines.push(`|----|--------|------------|---------|---------|`);

    for (const w of worklogs) {
        const author = w.author?.displayName ?? '-';
        const started = w.started ? formatDate(w.started) : '-';
        // Escaped after truncating, so the escapes do not use up the 40 characters.
        const comment = w.comment
            ? escapePipe(adfToText(w.comment).replace(/\n/g, ' ').slice(0, 40))
            : '';
        lines.push(`| ${w.id} | ${author} | ${w.timeSpent ?? '-'} | ${started} | ${comment} |`);
    }

    return lines.join('\n');
}

// Boards to markdown
export function formatBoards(boards: JiraBoard[]): string {
    const lines: string[] = [];

    lines.push(`# Boards (${boards.length})`);
    lines.push('');

    if (boards.length === 0) {
        lines.push('No boards.');
        return lines.join('\n');
    }

    lines.push(`| ID | Name | Type |`);
    lines.push(`|----|------|------|`);
    for (const b of boards) {
        lines.push(`| ${b.id} | ${b.name} | ${b.type} |`);
    }

    return lines.join('\n');
}

// Sprints to markdown
export function formatSprints(boardId: string, sprints: JiraSprint[]): string {
    const lines: string[] = [];

    lines.push(`# Sprints for board ${boardId} (${sprints.length})`);
    lines.push('');

    if (sprints.length === 0) {
        lines.push('No sprints.');
        return lines.join('\n');
    }

    lines.push(`| ID | Name | State | Start | End |`);
    lines.push(`|----|------|-------|-------|-----|`);
    for (const s of sprints) {
        const start = s.startDate ? formatVersionDate(s.startDate) : '-';
        const end = s.endDate ? formatVersionDate(s.endDate) : '-';
        lines.push(`| ${s.id} | ${s.name} | ${s.state} | ${start} | ${end} |`);
    }

    return lines.join('\n');
}

// Date formatting for versions (date only, no time)
function formatVersionDate(dateStr: string | undefined): string {
    if (!dateStr) return '-';
    return new Date(dateStr).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    });
}

// Versions list to markdown
export function formatVersions(projectKey: string, versions: JiraVersion[]): string {
    const lines: string[] = [];

    lines.push(`# Versions for ${projectKey} (${versions.length})`);
    lines.push('');

    if (versions.length === 0) {
        lines.push('No versions found.');
        return lines.join('\n');
    }

    lines.push(`| Name | Status | Release Date | Description |`);
    lines.push(`|------|--------|--------------|-------------|`);

    for (const version of versions) {
        const status = version.released ? 'Released' : version.archived ? 'Archived' : 'Unreleased';
        const desc = version.description?.slice(0, 40) ?? '';
        const releaseDate = formatVersionDate(version.releaseDate);
        lines.push(`| ${version.name} | ${status} | ${releaseDate} | ${desc} |`);
    }

    return lines.join('\n');
}

// Single version to markdown
export function formatVersion(version: JiraVersion): string {
    const lines: string[] = [];

    lines.push(`# Version: ${version.name}`);
    lines.push('');
    lines.push(`| Field | Value |`);
    lines.push(`|-------|-------|`);
    lines.push(`| ID | ${version.id} |`);
    lines.push(
        `| Status | ${version.released ? 'Released' : version.archived ? 'Archived' : 'Unreleased'} |`,
    );

    if (version.startDate) {
        lines.push(`| Start Date | ${formatVersionDate(version.startDate)} |`);
    }
    if (version.releaseDate) {
        lines.push(`| Release Date | ${formatVersionDate(version.releaseDate)} |`);
    }

    if (version.description) {
        lines.push('');
        lines.push('## Description');
        lines.push('');
        lines.push(version.description);
    }

    return lines.join('\n');
}

// `af jira request types <service-desk>`
export function formatRequestTypes(serviceDesk: string, types: RequestType[]): string {
    const lines: string[] = [];

    lines.push(`# Request Types for service desk ${serviceDesk} (${types.length})`);
    lines.push('');

    if (types.length === 0) {
        lines.push('No request types found.');
        return lines.join('\n');
    }

    lines.push(`| ID | Name | Description |`);
    lines.push(`|----|------|-------------|`);
    for (const type of types) {
        const description = (type.description ?? '').slice(0, 80);
        lines.push(`| ${type.id} | ${tableCell(type.name)} | ${tableCell(description)} |`);
    }
    lines.push('');
    lines.push(`Fields: af jira request fields ${serviceDesk} <request-type-id>`);

    return lines.join('\n');
}

// `af jira request fields <service-desk> <request-type>`: what `request create`
// takes. The Name column is the name `--field` accepts.
export function formatRequestTypeFields(
    serviceDesk: string,
    requestType: string,
    fields: RequestTypeField[],
): string {
    const lines: string[] = [];

    lines.push(
        `# Fields of request type ${requestType} in service desk ${serviceDesk} (${fields.length})`,
    );
    lines.push('');

    if (fields.length === 0) {
        lines.push('No fields found.');
        return lines.join('\n');
    }

    lines.push(`| ID | Name | Type | Required | Valid Values |`);
    lines.push(`|----|------|------|----------|--------------|`);
    for (const field of fields) {
        const valid = (field.validValues ?? []).map(v => v.label ?? v.value ?? '').join(', ');
        lines.push(
            `| ${field.fieldId} | ${tableCell(field.name)} | ${fieldTypeLabel(field)} | ${field.required ? '✓' : ''} | ${tableCell(valid)} |`,
        );
    }

    return lines.join('\n');
}
