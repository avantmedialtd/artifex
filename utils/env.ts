import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Parse the text of a .env file into a map of names to values.
 *
 * - Parses KEY=value pairs
 * - Handles quoted values (single and double quotes)
 * - Ignores comments (lines starting with #)
 * - Ignores empty lines and lines without `=`
 * - Keeps the first value when a name appears more than once
 */
export function parseEnvContent(content: string): Map<string, string> {
    const values = new Map<string, string>();

    for (const line of content.split('\n')) {
        const trimmed = line.trim();

        // Skip empty lines and comments
        if (!trimmed || trimmed.startsWith('#')) {
            continue;
        }

        const eqIndex = trimmed.indexOf('=');
        if (eqIndex === -1) {
            continue;
        }

        const key = trimmed.slice(0, eqIndex).trim();
        let value = trimmed.slice(eqIndex + 1).trim();

        // Remove surrounding quotes if present
        if (
            value.length >= 2 &&
            ((value.startsWith('"') && value.endsWith('"')) ||
                (value.startsWith("'") && value.endsWith("'")))
        ) {
            value = value.slice(1, -1);
        }

        if (!values.has(key)) {
            values.set(key, value);
        }
    }

    return values;
}

/**
 * Load environment variables from a .env file in the current working directory.
 * Silently skips if the file doesn't exist - never fails.
 * Does not overwrite existing environment variables.
 *
 * Credentials kept in the per-user credentials file (see utils/credentials.ts)
 * never pass through here and never reach process.env.
 */
export function loadEnv(): void {
    const envPath = join(process.cwd(), '.env');

    if (!existsSync(envPath)) {
        return; // Silently skip if .env doesn't exist
    }

    const content = readFileSync(envPath, 'utf-8');

    for (const [key, value] of parseEnvContent(content)) {
        if (process.env[key] === undefined) {
            process.env[key] = value;
        }
    }
}
