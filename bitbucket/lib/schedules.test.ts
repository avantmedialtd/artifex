import { describe, it, expect } from 'vitest';
import { buildScheduleBody, checkCronPattern, parseSelector } from './schedules.ts';

describe('checkCronPattern', () => {
    it('accepts a 7-field pattern and normalizes its whitespace', () => {
        expect(checkCronPattern('  0 0  2 * * ? * ')).toBe('0 0 2 * * ? *');
    });

    it('rejects a 5-field pattern and shows the 7-field equivalent', () => {
        expect(() => checkCronPattern('30 2 * * *')).toThrow('use "0 30 2 * * ? *"');
    });

    it('does not convert a 5-field pattern that names days of the week', () => {
        const attempt = () => checkCronPattern('0 2 * * 1-5');
        expect(attempt).toThrow('got 5 fields');
        expect(attempt).toThrow('MON-FRI');
        expect(attempt).not.toThrow('use "0 0 2');
    });

    it('rejects any other field count with an example', () => {
        expect(() => checkCronPattern('0 0 2 * * ?')).toThrow('got 6 fields');
        expect(() => checkCronPattern('')).toThrow('got 0 fields');
        expect(() => checkCronPattern('nightly')).toThrow('got 1 field.');
    });
});

describe('parseSelector', () => {
    it('maps --custom to a custom selector', () => {
        expect(parseSelector('nightly', undefined)).toEqual({ type: 'custom', pattern: 'nightly' });
    });

    it('reads --selector TYPE and TYPE:PATTERN', () => {
        expect(parseSelector(undefined, 'default')).toEqual({ type: 'default' });
        expect(parseSelector(undefined, 'branches:release/*:x')).toEqual({
            type: 'branches',
            pattern: 'release/*:x',
        });
    });

    it('requires exactly one of --custom and --selector', () => {
        expect(() => parseSelector(undefined, undefined)).toThrow('--custom NAME');
        expect(() => parseSelector('a', 'default')).toThrow('mutually exclusive');
    });

    it('rejects an unknown type, an empty pattern and a nameless custom', () => {
        expect(() => parseSelector(undefined, 'nope')).toThrow('invalid --selector type "nope"');
        expect(() => parseSelector(undefined, 'branches:')).toThrow('empty pattern');
        expect(() => parseSelector(undefined, 'custom')).toThrow('custom:NAME');
        expect(() => parseSelector('', undefined)).toThrow('requires a pipeline name');
    });
});

describe('buildScheduleBody', () => {
    it('builds an enabled branch schedule', () => {
        expect(
            buildScheduleBody({
                branch: 'main',
                cron: '0 0 2 * * ? *',
                selector: { type: 'custom', pattern: 'nightly' },
            }),
        ).toEqual({
            type: 'pipeline_schedule',
            enabled: true,
            cron_pattern: '0 0 2 * * ? *',
            target: {
                type: 'pipeline_ref_target',
                ref_type: 'branch',
                ref_name: 'main',
                selector: { type: 'custom', pattern: 'nightly' },
            },
        });
    });
});
