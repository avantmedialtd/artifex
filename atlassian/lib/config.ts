/**
 * Shared Atlassian configuration module.
 *
 * Reads credentials from the per-user credentials file or the environment
 * (see utils/credentials.ts), with ATLASSIAN_* preferred and JIRA_* as legacy
 * fallback. Used by both Jira and Confluence clients.
 */

import {
    missingCredentialHint,
    resolveCredentials,
    type ResolvedCredentials,
} from '../../utils/credentials.ts';

export interface AtlassianConfig {
    baseUrl: string;
    email: string;
    apiToken: string;
}

/**
 * Get one value with fallback to its legacy name.
 * Throws a descriptive error if neither is set.
 */
function requireValue(
    resolved: ResolvedCredentials,
    key: string,
    name: string,
    legacyName: string,
): string {
    const value = resolved.values[key];
    if (!value) {
        if (resolved.source === 'file') {
            throw new Error(`${name} is not set. ${missingCredentialHint(resolved, name)}`);
        }
        throw new Error(
            `${name} is not set. ${missingCredentialHint(resolved, name)}\n` +
                'The variables are:\n' +
                '  ATLASSIAN_BASE_URL=https://your-domain.atlassian.net\n' +
                '  ATLASSIAN_EMAIL=your-email@example.com\n' +
                '  ATLASSIAN_API_TOKEN=your-api-token\n\n' +
                `Legacy variables are also supported (${legacyName} for ${name}):\n` +
                '  JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN',
        );
    }
    return value;
}

/**
 * Get Atlassian configuration from the credentials file or the environment.
 * Prefers ATLASSIAN_* variables, falls back to JIRA_* for backward compatibility.
 */
export function getAtlassianConfig(): AtlassianConfig {
    const resolved = resolveCredentials('atlassian');
    return {
        baseUrl: requireValue(resolved, 'baseUrl', 'ATLASSIAN_BASE_URL', 'JIRA_BASE_URL').replace(
            /\/$/,
            '',
        ),
        email: requireValue(resolved, 'email', 'ATLASSIAN_EMAIL', 'JIRA_EMAIL'),
        apiToken: requireValue(resolved, 'apiToken', 'ATLASSIAN_API_TOKEN', 'JIRA_API_TOKEN'),
    };
}
