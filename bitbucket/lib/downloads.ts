/**
 * Repository Downloads: the argument checks of `af bb downloads get` and
 * `af bb downloads upload`, done before any file is sent or written.
 *
 * Downloads are files attached to a repository, outside git. They are the
 * route Atlassian recommends for getting a pipeline step's output (a test
 * report, a build) out of Bitbucket, because step artifacts have no public API.
 * A download is identified by its name alone, and uploading a name that exists
 * replaces the file.
 */

import { statSync } from 'node:fs';
import { basename } from 'node:path';
import { compileNamePattern } from '../../atlassian/lib/download.ts';
import { assertNotCredentialsFile } from '../../utils/credentials.ts';
import type { BitbucketDownload } from './types.ts';

/** A download name on one line: control characters show as `_`. Names are untrusted. */
function printable(name: string): string {
    // eslint-disable-next-line no-control-regex
    return name.replace(/[\u0000-\u001f\u007f]/g, '_');
}

function nameList(downloads: readonly BitbucketDownload[]): string[] {
    return downloads.map(download => `  ${printable(download.name)}`);
}

/**
 * The downloads a `get` call selects: those named exactly by `names` (all of
 * them when none is named), narrowed by the `--name` pattern. A name that does
 * not exist, or a pattern that matches nothing, throws an error listing the
 * names there are, so the call can be corrected without another request.
 */
export function selectDownloads(
    downloads: readonly BitbucketDownload[],
    names: readonly string[],
    pattern: string | undefined,
): BitbucketDownload[] {
    let selected = [...downloads];
    if (names.length > 0) {
        const wanted = new Set(names);
        const known = new Set(downloads.map(download => download.name));
        const missing = [...wanted].filter(name => !known.has(name));
        if (missing.length > 0) {
            throw new Error(
                [
                    `No download named ${missing.map(name => `'${printable(name)}'`).join(', ')}.` +
                        (downloads.length > 0
                            ? ' The downloads are:'
                            : ' The repository has no downloads.'),
                    ...nameList(downloads),
                ].join('\n'),
            );
        }
        selected = selected.filter(download => wanted.has(download.name));
    }
    if (pattern !== undefined) {
        const matches = compileNamePattern(pattern);
        const narrowed = selected.filter(download => matches(download.name));
        if (narrowed.length === 0 && selected.length > 0) {
            throw new Error(
                [
                    `No download matches --name '${pattern}'. The downloads are:`,
                    ...nameList(selected),
                ].join('\n'),
            );
        }
        selected = narrowed;
    }
    return selected;
}

/** One file to upload: where it is, and the name it gets in Downloads. */
export interface PlannedUpload {
    path: string;
    name: string;
    size: number;
}

/**
 * Checks the files of an `upload` call and names them. Each path must be a
 * regular file, and not the af credentials file. A file is stored under its base name, or under `as` when one
 * file is given. Two files that would get the same name are an error, because
 * the second would replace the first.
 */
export function planUploads(
    paths: readonly string[],
    as: string | undefined,
    stat: (path: string) => { isFile(): boolean; size: number } = statSync,
): PlannedUpload[] {
    if (paths.length === 0) throw new Error('file path required');
    if (as !== undefined) {
        if (paths.length > 1) throw new Error('--as names one file, but several were given');
        if (as === '' || as.includes('/')) {
            throw new Error('--as needs a file name without "/"');
        }
    }
    const planned = paths.map(path => {
        let info: { isFile(): boolean; size: number };
        try {
            info = stat(path);
        } catch {
            throw new Error(`File not found: ${path}`);
        }
        if (!info.isFile()) throw new Error(`Not a file: ${path}`);
        assertNotCredentialsFile(path);
        return { path, name: as ?? basename(path), size: info.size };
    });
    const seen = new Map<string, string>();
    for (const upload of planned) {
        const first = seen.get(upload.name);
        if (first !== undefined) {
            throw new Error(
                `${first} and ${upload.path} would both be stored as '${upload.name}'. ` +
                    'Upload them separately, using --as for one.',
            );
        }
        seen.set(upload.name, upload.path);
    }
    return planned;
}
