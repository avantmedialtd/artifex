/**
 * Jenkins configuration module.
 *
 * Reads JENKINS_* credentials from the per-user credentials file or the
 * environment (see utils/credentials.ts).
 */

import {
    missingCredentialHint,
    resolveCredentials,
    type ResolvedCredentials,
} from '../../utils/credentials.ts';

export interface JenkinsConfig {
    baseUrl: string;
    user: string;
    apiToken: string;
}

function requireValue(resolved: ResolvedCredentials, key: string, name: string): string {
    const value = resolved.values[key];
    if (!value) {
        if (resolved.source === 'file') {
            throw new Error(`${name} is not set. ${missingCredentialHint(resolved, name)}`);
        }
        throw new Error(
            `${name} is not set. ${missingCredentialHint(resolved, name)}\n` +
                'The variables are:\n' +
                '  JENKINS_BASE_URL=https://jenkins.example.com\n' +
                '  JENKINS_USER=your-username\n' +
                '  JENKINS_API_TOKEN=your-api-token',
        );
    }
    return value;
}

export function getJenkinsConfig(): JenkinsConfig {
    const resolved = resolveCredentials('jenkins');
    return {
        baseUrl: requireValue(resolved, 'baseUrl', 'JENKINS_BASE_URL').replace(/\/$/, ''),
        user: requireValue(resolved, 'user', 'JENKINS_USER'),
        apiToken: requireValue(resolved, 'apiToken', 'JENKINS_API_TOKEN'),
    };
}
