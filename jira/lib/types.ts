// Jira API Types

// Re-export shared ADF types under Jira-prefixed names for backward compatibility
import type { AdfDocument, AdfNode } from '../../atlassian/lib/adf-types.ts';
export type JiraAdfDocument = AdfDocument;
export type JiraAdfNode = AdfNode;

export interface JiraUser {
    accountId: string;
    emailAddress?: string;
    displayName: string;
    active: boolean;
}

export interface JiraStatus {
    id: string;
    name: string;
    statusCategory: {
        id: number;
        key: string;
        name: string;
    };
}

export interface JiraIssueType {
    id: string;
    name: string;
    description?: string;
    subtask: boolean;
}

export interface JiraPriority {
    id: string;
    name: string;
}

export interface JiraProject {
    id: string;
    key: string;
    name: string;
    projectTypeKey: string;
}

export interface JiraVersion {
    id: string;
    name: string;
    description?: string;
    archived: boolean;
    released: boolean;
    startDate?: string;
    releaseDate?: string;
    projectId?: number;
    self?: string;
}

export interface JiraTimeTracking {
    originalEstimate?: string;
    originalEstimateSeconds?: number;
    remainingEstimate?: string;
    remainingEstimateSeconds?: number;
    timeSpent?: string;
    timeSpentSeconds?: number;
}

export interface JiraComment {
    id: string;
    author: JiraUser;
    body: string | JiraAdfDocument;
    created: string;
    updated: string;
}

export interface JiraWorklog {
    id: string;
    author?: JiraUser;
    comment?: string | JiraAdfDocument;
    timeSpent?: string;
    timeSpentSeconds?: number;
    started?: string;
    created?: string;
    updated?: string;
}

export interface JiraTransitionField {
    required: boolean;
    name: string;
    schema?: {
        type: string;
        items?: string;
        custom?: string;
    };
    operations?: string[];
    allowedValues?: unknown[];
}

export interface JiraTransition {
    id: string;
    name: string;
    to: JiraStatus;
    // Present when transitions are fetched with `?expand=transitions.fields`.
    hasScreen?: boolean;
    fields?: Record<string, JiraTransitionField>;
}

export interface JiraVisibility {
    type: 'group' | 'role';
    value: string;
    identifier?: string;
}

// Returned by GET /issue/{key}/editmeta — the per-issue edit-context twin of createmeta.
export interface JiraEditMetaResponse {
    fields: Record<string, JiraTransitionField>;
}

// Agile API (/rest/agile/1.0) entities.
export interface JiraBoard {
    id: number;
    name: string;
    type: string;
}

export interface JiraSprint {
    id: number;
    name: string;
    state: string;
    startDate?: string;
    endDate?: string;
    originBoardId?: number;
    goal?: string;
}

// Bulk operations are asynchronous: a submit returns a taskId to poll.
export interface BulkTaskSubmitResponse {
    taskId: string;
}

export interface BulkTaskStatus {
    taskId: string;
    // Observed values include ENQUEUED / RUNNING / COMPLETE; the failure enum is
    // not fully documented, so callers match defensively on the string.
    status: string;
    progressPercent?: number;
    processedAccessibleIssues?: Array<string | number>;
    invalidOrInaccessibleIssueCount?: number;
    totalIssueCount?: number;
    created?: number;
    started?: number;
    updated?: number;
}

export interface JiraIssueLinkType {
    id: string;
    name: string;
    inward: string;
    outward: string;
}

export interface JiraIssueLink {
    id: string;
    type: JiraIssueLinkType;
    inwardIssue?: {
        key: string;
        fields: {
            summary: string;
            status: JiraStatus;
        };
    };
    outwardIssue?: {
        key: string;
        fields: {
            summary: string;
            status: JiraStatus;
        };
    };
}

export interface JiraRemoteLink {
    id: number;
    object: {
        url: string;
        title: string;
    };
}

// An issue attachment, as in `fields.attachment` and GET /attachment/{id}.
export interface JiraAttachment {
    id: string;
    filename: string;
    size: number;
    mimeType: string;
    content: string;
    thumbnail?: string;
    created: string;
    author: JiraUser;
}

export interface JiraIssueFields {
    summary: string;
    description?: string | JiraAdfDocument | null;
    status: JiraStatus;
    issuetype: JiraIssueType;
    priority?: JiraPriority;
    assignee?: JiraUser | null;
    reporter?: JiraUser;
    project: JiraProject;
    created: string;
    updated: string;
    labels?: string[];
    comment?: {
        comments: JiraComment[];
        total: number;
    };
    parent?: {
        key: string;
        fields: {
            summary: string;
        };
    };
    subtasks?: Array<{
        key: string;
        fields: {
            summary: string;
            status: JiraStatus;
        };
    }>;
    issuelinks?: JiraIssueLink[];
    attachment?: JiraAttachment[];
    timetracking?: JiraTimeTracking;
    fixVersions?: JiraVersion[];
    versions?: JiraVersion[]; // affectedVersions in API response
    // Custom fields arrive as customfield_<digits>; their value shape depends on schema type.
    [key: string]: unknown;
}

export interface JiraIssue {
    id: string;
    key: string;
    self: string;
    fields: JiraIssueFields;
}

export interface JiraSearchResult {
    startAt?: number;
    maxResults?: number;
    total?: number;
    // New API uses isLast instead of total (CHANGE-2046 migration)
    isLast?: boolean;
    issues: JiraIssue[];
}

export interface JiraTransitionsResponse {
    transitions: JiraTransition[];
}

export interface JiraCreateIssueRequest {
    fields: {
        project: { key: string };
        issuetype: { name: string };
        summary: string;
        description?: JiraAdfDocument;
        priority?: { name: string };
        assignee?: { accountId: string };
        labels?: string[];
        parent?: { key: string };
        timetracking?: {
            originalEstimate?: string;
        };
        fixVersions?: Array<{ name: string }>;
        versions?: Array<{ name: string }>; // affectedVersions
        // Custom fields: customfield_<digits> → value whose shape depends on schema type.
        [key: string]: unknown;
    };
}

export interface JiraUpdateIssueRequest {
    fields: Partial<{
        summary: string;
        description: JiraAdfDocument | null;
        priority: { name: string };
        assignee: { accountId: string } | null;
        labels: string[];
        timetracking: {
            originalEstimate?: string;
            remainingEstimate?: string;
        };
        fixVersions: Array<{ name: string }>;
        versions: Array<{ name: string }>; // affectedVersions
    }> & {
        [key: string]: unknown;
    };
}

export interface JiraCreateVersionRequest {
    name: string;
    projectId: number;
    description?: string;
    startDate?: string;
    releaseDate?: string;
    released?: boolean;
    archived?: boolean;
}

export interface JiraUpdateVersionRequest {
    name?: string;
    description?: string;
    startDate?: string;
    releaseDate?: string;
    released?: boolean;
    archived?: boolean;
}

export interface JiraCreateCommentRequest {
    body: JiraAdfDocument;
}

export interface JiraError {
    errorMessages: string[];
    /** Per-field messages; the Service Desk API can send a list of messages instead. */
    errors: Record<string, string> | { errorMessage?: string }[];
    /** The Service Desk API usually reports one message. */
    errorMessage?: string;
}

// CLI Types
export interface CommandOptions {
    json?: boolean;
    project?: string;
    type?: string;
    summary?: string;
    description?: string;
    priority?: string;
    assignee?: string;
    labels?: string;
    to?: string;
    add?: string;
    limit?: number;
    parent?: string;
    fixVersion?: string;
    affectedVersion?: string;
}

export interface ParsedArgs {
    command: string;
    args: string[];
    options: CommandOptions;
}
