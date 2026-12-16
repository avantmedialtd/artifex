/**
 * Pipeline schedules: the argument checks and the request body of
 * `af bb pipeline schedule create`.
 *
 * Bitbucket's schedule API takes a 7-field cron pattern with seconds and a
 * year (`0 0 12 * * ? *` is 12:00 UTC every day), not the 5-field crontab
 * form, and a target whose `selector` names the pipeline in
 * `bitbucket-pipelines.yml`. Both are checked here, before any request.
 */

import type {
    BitbucketCreateScheduleRequest,
    BitbucketPipelineSelector,
    BitbucketPipelineSelectorType,
} from './types.ts';

const CRON_FIELDS = 'seconds minutes hours day-of-month month day-of-week year';

/**
 * Returns the pattern with its whitespace normalized, or throws when it does
 * not have 7 fields. A 5-field crontab pattern is not converted, because its
 * day-of-week numbers mean different days in the two forms; the error shows
 * the 7-field equivalent when there is a safe one.
 */
export function checkCronPattern(pattern: string): string {
    const fields = pattern.trim().split(/\s+/).filter(Boolean);
    if (fields.length === 7) return fields.join(' ');

    let message =
        `--cron takes Bitbucket's 7-field pattern (${CRON_FIELDS}; times are UTC), ` +
        `got ${fields.length} field${fields.length === 1 ? '' : 's'}.`;
    if (fields.length === 5) {
        const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;
        message +=
            dayOfWeek === '*'
                ? ` For "${fields.join(' ')}" use "0 ${minute} ${hour} ${dayOfMonth} ${month} ? *".`
                : ' Put "?" in day-of-month and name the days, e.g. "0 0 2 ? * MON-FRI *".';
    } else {
        message += ' Example: "0 0 2 * * ? *" runs at 02:00 UTC every day.';
    }
    throw new Error(message);
}

const SELECTOR_TYPES = new Set<BitbucketPipelineSelectorType>([
    'branches',
    'tags',
    'bookmarks',
    'default',
    'custom',
]);

/**
 * The pipeline a schedule runs: `--custom NAME` is the custom pipeline NAME,
 * and `--selector TYPE[:PATTERN]` is any other definition (`default`,
 * `branches:main`). Exactly one of the two is required.
 */
export function parseSelector(
    custom: string | undefined,
    selector: string | undefined,
): BitbucketPipelineSelector {
    if (custom !== undefined && selector !== undefined) {
        throw new Error('--custom and --selector are mutually exclusive');
    }
    if (custom !== undefined) {
        if (custom === '') throw new Error('--custom requires a pipeline name');
        return { type: 'custom', pattern: custom };
    }
    if (selector === undefined) {
        throw new Error(
            'schedule create needs the pipeline to run: --custom NAME for a custom pipeline, ' +
                'or --selector TYPE[:PATTERN] (e.g. --selector default, --selector branches:main)',
        );
    }
    const idx = selector.indexOf(':');
    const type = (idx < 0 ? selector : selector.slice(0, idx)) as BitbucketPipelineSelectorType;
    const pattern = idx < 0 ? undefined : selector.slice(idx + 1);
    if (!SELECTOR_TYPES.has(type)) {
        throw new Error(
            `invalid --selector type "${type}" (expected one of ${[...SELECTOR_TYPES].join(', ')})`,
        );
    }
    if (pattern === '') throw new Error('--selector has an empty pattern after ":"');
    if (type === 'custom' && pattern === undefined) {
        throw new Error('--selector custom needs a pipeline name: custom:NAME');
    }
    return pattern === undefined ? { type } : { type, pattern };
}

export interface CreateScheduleOptions {
    branch: string;
    /** A 7-field pattern, as `checkCronPattern` returns it. */
    cron: string;
    selector: BitbucketPipelineSelector;
}

/** The POST body for a new, enabled schedule on a branch. */
export function buildScheduleBody(opts: CreateScheduleOptions): BitbucketCreateScheduleRequest {
    return {
        type: 'pipeline_schedule',
        enabled: true,
        cron_pattern: opts.cron,
        target: {
            type: 'pipeline_ref_target',
            ref_type: 'branch',
            ref_name: opts.branch,
            selector: opts.selector,
        },
    };
}
