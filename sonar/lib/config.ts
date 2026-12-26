/**
 * SonarQube configuration resolution.
 *
 * Three pieces of config, three different resolution rules:
 *   - token:      SONAR_TOKEN from env → the credentials file (no further fallback —
 *                 secrets do not belong in properties files)
 *   - baseUrl:    SONAR_BASE_URL from env → the credentials file → sonar.host.url in
 *                 sonar-project.properties. A SONAR_TOKEN from the credentials file
 *                 needs its SONAR_BASE_URL from the file too: neither the
 *                 environment nor sonar.host.url may decide where it goes (see
 *                 utils/credentials.ts).
 *   - projectKey: --project flag    → sonar.projectKey in sonar-project.properties
 *
 * The properties file is located by walking up from `cwd` (defaults to process.cwd()).
 */

import {
    missingCredentialHint,
    resolveCredentials,
    tokenFromFile,
} from '../../utils/credentials.ts';
import { loadProperties, propertiesSearchPath } from './properties.ts';

export interface SonarConfig {
    baseUrl: string;
    projectKey: string;
    token: string;
    /** Path to the properties file used during resolution, or null when none. */
    propertiesPath: string | null;
}

export interface ResolveSonarConfigOptions {
    /** Explicit project key from a `--project` flag. */
    projectFlag?: string;
    /** Working directory to search from. Defaults to `process.cwd()`. */
    cwd?: string;
    /** Override `process.env` (for tests). */
    env?: NodeJS.ProcessEnv;
}

export class SonarConfigError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SonarConfigError';
    }
}

function stripTrailingSlash(url: string): string {
    return url.replace(/\/+$/, '');
}

export function getSonarConfig(options: ResolveSonarConfigOptions = {}): SonarConfig {
    const cwd = options.cwd ?? process.cwd();

    let resolved;
    try {
        resolved = resolveCredentials('sonar', { env: options.env });
    } catch (err) {
        throw new SonarConfigError((err as Error).message);
    }

    const token = resolved.values.token;
    if (!token) {
        throw new SonarConfigError(
            'SONAR_TOKEN is not set. ' +
                'Create a user token in your SonarQube account and set:\n' +
                '  SONAR_TOKEN=<token>\n' +
                missingCredentialHint(),
        );
    }

    const props = loadProperties(cwd);

    const credentialBaseUrl = resolved.values.baseUrl?.trim();
    const propsBaseUrl = props?.values['sonar.host.url']?.trim();
    // sonar-project.properties sits in the checkout, where anyone who can write
    // the project can change it, so it never decides where a token from the
    // credentials file goes.
    if (!credentialBaseUrl && tokenFromFile(resolved)) {
        throw new SonarConfigError(
            `SONAR_BASE_URL is not set. ${missingCredentialHint(resolved, 'baseUrl')}` +
                (propsBaseUrl
                    ? '\nsonar.host.url in sonar-project.properties is not used with a token from the credentials file.'
                    : ''),
        );
    }
    const rawBaseUrl = credentialBaseUrl || propsBaseUrl;
    if (!rawBaseUrl) {
        const searched = propertiesSearchPath(cwd).join('\n  ');
        throw new SonarConfigError(
            'SonarQube base URL could not be resolved.\n' +
                'Set SONAR_BASE_URL or add `sonar.host.url=...` to sonar-project.properties.\n' +
                'Searched for sonar-project.properties in:\n  ' +
                searched,
        );
    }
    const baseUrl = stripTrailingSlash(rawBaseUrl);

    const flagKey = options.projectFlag?.trim();
    const propsKey = props?.values['sonar.projectKey']?.trim();
    const projectKey = flagKey || propsKey;
    if (!projectKey) {
        const searched = propertiesSearchPath(cwd).join('\n  ');
        throw new SonarConfigError(
            'SonarQube project key could not be resolved.\n' +
                'Pass --project <key> or add `sonar.projectKey=...` to sonar-project.properties.\n' +
                'Searched for sonar-project.properties in:\n  ' +
                searched,
        );
    }

    return {
        baseUrl,
        projectKey,
        token,
        propertiesPath: props?.path ?? null,
    };
}
