import { describe, it, expect } from 'vitest';
import { planUploads, selectDownloads } from './downloads.ts';
import type { BitbucketDownload } from './types.ts';

const DOWNLOADS: BitbucketDownload[] = [
    { name: 'report-41.zip', size: 10 },
    { name: 'report-42.zip', size: 20 },
    { name: 'notes.txt', size: 5 },
];
const names = (selected: BitbucketDownload[]): string[] => selected.map(d => d.name);

describe('selectDownloads', () => {
    it('selects everything without names or a pattern', () => {
        expect(selectDownloads(DOWNLOADS, [], undefined)).toEqual(DOWNLOADS);
    });

    it('selects by exact name, a repeated name counting once', () => {
        expect(names(selectDownloads(DOWNLOADS, ['notes.txt', 'notes.txt'], undefined))).toEqual([
            'notes.txt',
        ]);
    });

    it('narrows by pattern, ignoring case', () => {
        expect(names(selectDownloads(DOWNLOADS, [], 'REPORT-*.zip'))).toEqual([
            'report-41.zip',
            'report-42.zip',
        ]);
        expect(names(selectDownloads(DOWNLOADS, ['report-41.zip'], '*.zip'))).toEqual([
            'report-41.zip',
        ]);
    });

    it('lists the names when one does not exist', () => {
        const attempt = () => selectDownloads(DOWNLOADS, ['report-43.zip'], undefined);
        expect(attempt).toThrow("No download named 'report-43.zip'. The downloads are:");
        expect(attempt).toThrow('  notes.txt');
    });

    it('says so when a name is asked of an empty repository', () => {
        expect(() => selectDownloads([], ['a.zip'], undefined)).toThrow(
            'The repository has no downloads.',
        );
    });

    it('lists the names when the pattern matches nothing', () => {
        expect(() => selectDownloads(DOWNLOADS, [], '*.png')).toThrow(
            "No download matches --name '*.png'. The downloads are:",
        );
    });

    it('shows control characters in a name as _', () => {
        expect(() => selectDownloads([{ name: 'a\nb', size: 1 }], ['x\u001b'], undefined)).toThrow(
            "No download named 'x_'. The downloads are:\n  a_b",
        );
    });
});

describe('planUploads', () => {
    const file = (size: number) => ({ isFile: () => true, size });
    const stat = (path: string) => {
        if (path === 'missing.zip') throw new Error('ENOENT');
        if (path === 'dir') return { isFile: () => false, size: 0 };
        return file(7);
    };

    it('names each file by its base name', () => {
        expect(planUploads(['out/report.zip', 'b.txt'], undefined, stat)).toEqual([
            { path: 'out/report.zip', name: 'report.zip', size: 7 },
            { path: 'b.txt', name: 'b.txt', size: 7 },
        ]);
    });

    it('renames one file with --as', () => {
        expect(planUploads(['out/report.zip'], 'report-42.zip', stat)).toEqual([
            { path: 'out/report.zip', name: 'report-42.zip', size: 7 },
        ]);
    });

    it('rejects --as with several files, an empty name or a path', () => {
        expect(() => planUploads(['a', 'b'], 'x', stat)).toThrow('--as names one file');
        expect(() => planUploads(['a'], '', stat)).toThrow('--as needs a file name');
        expect(() => planUploads(['a'], 'x/y', stat)).toThrow('--as needs a file name');
    });

    it('rejects no file, a missing file and a directory', () => {
        expect(() => planUploads([], undefined, stat)).toThrow('file path required');
        expect(() => planUploads(['missing.zip'], undefined, stat)).toThrow(
            'File not found: missing.zip',
        );
        expect(() => planUploads(['dir'], undefined, stat)).toThrow('Not a file: dir');
    });

    it('rejects two files that would get the same name', () => {
        expect(() => planUploads(['a/r.zip', 'b/r.zip'], undefined, stat)).toThrow(
            "a/r.zip and b/r.zip would both be stored as 'r.zip'",
        );
    });
});
