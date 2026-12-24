/**
 * Bitbucket-specific authenticated request wrappers.
 *
 * Bitbucket Cloud does NOT accept Atlassian API tokens by default — the
 * tokens generated for Jira/Confluence are scoped to those products and
 * return 401 against api.bitbucket.org. A separate Bitbucket-specific
 * credential is required:
 *
 *   - Workspace API token (recommended for automation):
 *       https://bitbucket.org/<workspace>/workspace/settings/api-tokens
 *   - Repository access token (scoped to a single repo)
 *   - App password (legacy, being deprecated):
 *       https://bitbucket.org/account/settings/app-passwords/
 *
 * Configure in the per-user credentials file or the environment (see
 * utils/credentials.ts):
 *   BITBUCKET_USERNAME=<bitbucket username or workspace token label>
 *   BITBUCKET_API_TOKEN=<workspace API token / app password>
 *
 * `BITBUCKET_USERNAME` falls back to `ATLASSIAN_EMAIL` then `JIRA_EMAIL`
 * since the email address is often accepted as the username for app
 * passwords. `BITBUCKET_APP_PASSWORD` is also accepted as a legacy alias
 * for `BITBUCKET_API_TOKEN`.
 *
 * The actual HTTP work is delegated to atlassian/lib/request.ts; we only
 * override the Authorization header here.
 */

import {
    AtlassianHttpError,
    errorMessageFrom,
    paginate as sharedPaginate,
    request as sharedRequest,
    requestText as sharedRequestText,
} from '../../atlassian/lib/request.ts';
import { missingCredentialHint, resolveCredentials } from '../../utils/credentials.ts';

let _authHeader: string | null = null;

export function getBitbucketAuthHeader(): string {
    if (_authHeader) return _authHeader;

    const resolved = resolveCredentials('bitbucket');
    const username = resolved.values.username;
    const token = resolved.values.apiToken;

    if (resolved.source === 'file' && !username) {
        throw new Error(
            `BITBUCKET_USERNAME is not set. ${missingCredentialHint(resolved, 'BITBUCKET_USERNAME')}`,
        );
    }

    if (!username || !token) {
        throw new Error(
            'Bitbucket credentials not set. Bitbucket Cloud requires a separate token from Jira/Confluence:\n' +
                '  BITBUCKET_USERNAME=<bitbucket username or workspace token label>\n' +
                '  BITBUCKET_API_TOKEN=<workspace API token or app password>\n\n' +
                'Generate a workspace API token in Bitbucket: ' +
                'https://bitbucket.org/<workspace>/workspace/settings/api-tokens\n' +
                'BITBUCKET_USERNAME falls back to ATLASSIAN_EMAIL/JIRA_EMAIL when unset.\n' +
                missingCredentialHint(resolved, 'BITBUCKET_API_TOKEN'),
        );
    }

    _authHeader = `Basic ${Buffer.from(`${username}:${token}`).toString('base64')}`;
    return _authHeader;
}

/** Reset cached auth header (used by tests). */
export function resetBitbucketAuthCache(): void {
    _authHeader = null;
}

function withBitbucketAuth(options: RequestInit = {}): RequestInit {
    return {
        ...options,
        headers: {
            ...(options.headers as Record<string, string> | undefined),
            Authorization: getBitbucketAuthHeader(),
        },
    };
}

export async function bbRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
    return sharedRequest<T>(url, withBitbucketAuth(options));
}

export async function bbRequestText(url: string, options: RequestInit = {}): Promise<string> {
    return sharedRequestText(url, withBitbucketAuth(options));
}

/**
 * POSTs a multipart form with Bitbucket auth. `fetch` writes the
 * `Content-Type` itself, boundary included, so this does not go through the
 * JSON request helper. A non-2xx response throws `AtlassianHttpError`.
 */
export async function bbUpload(url: string, form: FormData): Promise<void> {
    const response = await fetch(url, {
        method: 'POST',
        headers: { Authorization: getBitbucketAuthHeader() },
        body: form,
    });
    if (!response.ok) {
        throw new AtlassianHttpError(await errorMessageFrom(response), response.status);
    }
    await response.body?.cancel();
}

export interface BbPaginateOptions {
    /**
     * Rewrite every `next` URL before it is followed, e.g. to re-apply a query
     * parameter the server may drop from (or mis-encode in) its `next` links.
     * Without it, `next` is followed verbatim.
     */
    mapNext?: (next: string) => string;
}

/**
 * Walk a Bitbucket Cloud cursor-paginated endpoint with Bitbucket auth.
 * Mirrors `paginate` from atlassian/lib but uses Bitbucket credentials.
 */
export async function* bbPaginate<T>(url: string, opts: BbPaginateOptions = {}): AsyncIterable<T> {
    let nextUrl: string | undefined = url;
    while (nextUrl) {
        const page: { values?: T[]; next?: string } = await bbRequest<{
            values?: T[];
            next?: string;
        }>(nextUrl);
        if (page.values) {
            for (const value of page.values) {
                yield value;
            }
        }
        nextUrl = page.next && opts.mapNext ? opts.mapNext(page.next) : page.next;
    }
}

// Re-export the shared paginate type alongside, so callers that don't need
// auth (none, currently) can still reach for it — kept for symmetry only.
export { sharedPaginate as paginateNoAuth };
