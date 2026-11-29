import { Buffer } from 'node:buffer';

import { describe, expect, it } from 'vitest';

import { GithubWholeJobLogExcerpt } from '#src/services/github-check-job-logs/github-whole-job-log-excerpt.ts';

const escape = String.fromCharCode(27);

class SampleLog {
  static lines(props: { second: number; count: number }): string {
    return Array.from(
      { length: props.count },
      (_, index) =>
        `2026-11-26T10:00:${String(props.second).padStart(2, '0')}.${String(index).padStart(7, '0')}Z line ${String(index + 1)} of second ${String(props.second)}`,
    ).join('\n');
  }
}

const testStep = {
  startedAt: '2026-11-26T10:00:04Z',
  completedAt: '2026-11-26T10:00:07Z',
};

describe('GithubWholeJobLogExcerpt', () => {
  it('keeps the last 40 lines of the step, without the lines of the steps around it', () => {
    const log = [
      SampleLog.lines({ second: 2, count: 5 }),
      SampleLog.lines({ second: 5, count: 60 }),
      SampleLog.lines({ second: 9, count: 5 }),
    ].join('\n');

    const tail = GithubWholeJobLogExcerpt.tail({ log, step: testStep });

    expect(tail).toHaveLength(40);
    expect(tail?.[0]).toBe('line 21 of second 5');
    expect(tail?.at(-1)).toBe('line 60 of second 5');
  });

  it('strips timestamps and ANSI escape codes but passes secret masking through', () => {
    const log = [
      `﻿2026-11-26T10:00:05.1234567Z ${escape}[31;1mError:${escape}[0m token ***`,
      '2026-11-26T10:00:06.0000000Z ##[error]Process completed with exit code 1.',
    ].join('\r\n');

    expect(GithubWholeJobLogExcerpt.tail({ log, step: testStep })).toEqual([
      'Error: token ***',
      '##[error]Process completed with exit code 1.',
    ]);
  });
});

describe('GithubWholeJobLogExcerpt edges', () => {
  it('keeps a line without a timestamp with the line before it', () => {
    const log = [
      '2026-11-26T10:00:05.0000000Z first',
      'continued with no timestamp',
      '2026-11-26T10:00:20.0000000Z later step',
    ].join('\n');

    expect(GithubWholeJobLogExcerpt.tail({ log, step: testStep })).toEqual([
      'first',
      'continued with no timestamp',
    ]);
  });

  it.each([
    { startedAt: null, completedAt: null },
    { startedAt: testStep.startedAt, completedAt: null },
    { startedAt: null, completedAt: testStep.completedAt },
  ])('omits the excerpt when step timing is incomplete', (step) => {
    expect(
      GithubWholeJobLogExcerpt.tail({
        log: SampleLog.lines({ second: 5, count: 3 }),
        step,
      }),
    ).toBeNull();
  });

  it('omits the excerpt when no line falls within the step', () => {
    const log = SampleLog.lines({ second: 30, count: 2 });
    expect(GithubWholeJobLogExcerpt.tail({ log, step: testStep })).toBeNull();
  });

  it('excludes seconds shared with adjacent steps', () => {
    const log = [
      '2026-11-26T10:00:04.0000000Z previous step',
      '2026-11-26T10:00:04.5000000Z ambiguous start',
      '2026-11-26T10:00:05.0000000Z failing step',
      '2026-11-26T10:00:07.0000000Z ambiguous end',
      '2026-11-26T10:00:07.5000000Z next step',
    ].join('\n');

    expect(
      GithubWholeJobLogExcerpt.tail({
        log,
        step: testStep,
        previousStep: { completedAt: testStep.startedAt },
        nextStep: { startedAt: testStep.completedAt },
      }),
    ).toEqual(['failing step']);
  });
});

describe('GithubWholeJobLogExcerpt groups', () => {
  it('recovers the failure from the only complete run group in a shared second', () => {
    const time = '2026-11-26T10:00:05Z';
    const log = [
      '2026-11-26T10:00:05.1000000Z ##[group]Run build',
      '2026-11-26T10:00:05.2000000Z build failed',
      '2026-11-26T10:00:05.3000000Z ##[endgroup]',
    ].join('\n');

    expect(
      GithubWholeJobLogExcerpt.tail({
        log,
        step: { startedAt: time, completedAt: time },
        previousStep: { completedAt: time },
        nextStep: { startedAt: time },
      }),
    ).toEqual(['##[group]Run build', 'build failed', '##[endgroup]']);
  });

  it('does not read the runner’s displayed script as failure output', () => {
    const time = '2026-11-26T10:00:05Z';
    const log = [
      '2026-11-26T10:00:05.1000000Z ##[group]Run echo build failed',
      '2026-11-26T10:00:05.2000000Z echo build failed',
      '2026-11-26T10:00:05.2500000Z shell: bash',
      '2026-11-26T10:00:05.3000000Z ##[endgroup]',
    ].join('\n');

    expect(
      GithubWholeJobLogExcerpt.tail({
        log,
        step: { startedAt: time, completedAt: time },
        previousStep: { completedAt: time },
        nextStep: { startedAt: time },
      }),
    ).toBeNull();
  });

  it('leaves a shared second without reliable boundaries unattributed', () => {
    const time = '2026-11-26T10:00:05Z';
    const log = [
      '2026-11-26T10:00:05.1000000Z ##[group]Run install',
      '2026-11-26T10:00:05.2000000Z dependency failed, retrying',
      '2026-11-26T10:00:05.3000000Z ##[endgroup]',
      '2026-11-26T10:00:05.4000000Z arbitrary output',
    ].join('\n');

    expect(
      GithubWholeJobLogExcerpt.tail({
        log,
        step: { name: 'Build', startedAt: time, completedAt: time },
        previousStep: { name: 'Install', completedAt: time },
        nextStep: { name: 'Cleanup', startedAt: time },
      }),
    ).toBeNull();
    expect(
      GithubWholeJobLogExcerpt.tail({
        log,
        step: { startedAt: time, completedAt: time },
        previousStep: { completedAt: time },
        nextStep: { startedAt: time },
      }),
    ).toBeNull();
  });
});

describe('GithubWholeJobLogExcerpt named runner boundaries', () => {
  it('uses named runner debug markers to recover a custom-named step', () => {
    const time = '2026-11-26T10:00:05Z';
    const log = [
      '2026-11-26T10:00:05.0000000Z ##[debug]Finishing: Install',
      '2026-11-26T10:00:05.1000000Z ##[debug]Starting: Smoke tests',
      '2026-11-26T10:00:05.2000000Z ##[group]Run make check',
      '2026-11-26T10:00:05.3000000Z ##[endgroup]',
      '2026-11-26T10:00:05.4000000Z smoke test failed',
      '2026-11-26T10:00:05.5000000Z ##[debug]Finishing: Smoke tests',
      '2026-11-26T10:00:05.6000000Z ##[debug]Starting: Cleanup',
    ].join('\n');

    expect(
      GithubWholeJobLogExcerpt.tail({
        log,
        step: { name: 'Smoke tests', startedAt: time, completedAt: time },
        previousStep: { name: 'Install', completedAt: time },
        nextStep: { name: 'Cleanup', startedAt: time },
      }),
    ).toEqual([
      '##[debug]Starting: Smoke tests',
      '##[group]Run make check',
      '##[endgroup]',
      'smoke test failed',
      '##[debug]Finishing: Smoke tests',
    ]);
  });
});

describe('GithubWholeJobLogExcerpt command exit boundaries', () => {
  const time = '2026-11-26T10:00:05Z';
  const steps = {
    step: { name: 'Run build', startedAt: time, completedAt: time },
    previousStep: { name: 'Install', completedAt: time },
    nextStep: { name: 'Cleanup', startedAt: time },
  };
  const details = ['##[group]Run build', 'shell: bash', '##[endgroup]'];
  const exit = '##[error]Process completed with exit code 1.';

  it('keeps a named command’s output through its terminal exit line', () => {
    const log = [...details, 'build failed', exit]
      .map((line) => time + ' ' + line)
      .join('\n');

    expect(GithubWholeJobLogExcerpt.tail({ ...steps, log })).toEqual([
      ...details,
      'build failed',
      exit,
    ]);
  });

  it('stops before a following cleanup group even if it is incomplete', () => {
    const log = [
      ...details,
      '##[group]Post job cleanup.',
      'cleanup failed',
      exit,
    ]
      .map((line) => time + ' ' + line)
      .join('\n');

    expect(GithubWholeJobLogExcerpt.tail({ ...steps, log })).toEqual(details);
  });

  it('does not treat an arbitrary output group as a script boundary', () => {
    const log = ['##[group]build', 'unrelated output', '##[endgroup]', exit]
      .map((line) => time + ' ' + line)
      .join('\n');

    expect(GithubWholeJobLogExcerpt.tail({ ...steps, log })).toBeNull();
  });
});

describe('GithubWholeJobLogExcerpt composite step boundaries', () => {
  const shared = '2026-11-26T10:00:06Z';
  const steps = {
    step: {
      name: 'Run owner/review@v1',
      startedAt: '2026-11-26T10:00:01Z',
      completedAt: shared,
    },
    previousStep: { name: 'Checkout', completedAt: '2026-11-26T10:00:01Z' },
    nextStep: { name: 'Post Run owner/review@v1', startedAt: shared },
  };
  const failure = [
    '##[warning]evidence could not be validated',
    'Outcome: INCOMPLETE',
    '##[error]review outcome is INCOMPLETE',
    '##[error]Process completed with exit code 1.',
    '##[end-action id=__owner_review.post;outcome=failure;conclusion=failure;duration_ms=8487]',
  ];

  it('keeps a composite step’s failure lines when the next step shares its last second', () => {
    const log = [
      '2026-11-26T10:00:01.0000000Z ##[group]Run owner/review@v1',
      '2026-11-26T10:00:01.0000001Z   env: x',
      '2026-11-26T10:00:01.0000002Z ##[endgroup]',
      '2026-11-26T10:00:01.0000003Z ##[start-action display=Inner;id=__inner]',
      '2026-11-26T10:00:03.0000000Z ##[group]Run owner/inner@v1',
      '2026-11-26T10:00:03.0000001Z inner output',
      '2026-11-26T10:00:03.0000002Z ##[endgroup]',
      '2026-11-26T10:00:04.0000000Z ##[end-action id=__inner;outcome=success;conclusion=success;duration_ms=3]',
      ...failure.map(
        (line, index) => `2026-11-26T10:00:06.000000${String(index)}Z ${line}`,
      ),
      '2026-11-26T10:00:06.1000000Z Post job cleanup.',
      '2026-11-26T10:00:06.1000001Z ##[start-action display=Inner;id=__inner]',
      '2026-11-26T10:00:06.1000002Z Post job cleanup.',
      '2026-11-26T10:00:07.0000000Z Cleaning up orphan processes',
    ].join('\n');

    const tail = GithubWholeJobLogExcerpt.tail({ ...steps, log });

    expect(tail?.slice(-failure.length)).toEqual(failure);
    expect(tail).not.toContain('Post job cleanup.');
  });
});

describe('GithubWholeJobLogExcerpt limits', () => {
  it('caps long lines and the size of the whole tail', () => {
    const long = `2026-11-26T10:00:05.0000000Z ${'x'.repeat(5000)}`;
    const wide = Array.from(
      { length: 40 },
      () => `2026-11-26T10:00:06.0000000Z ${'é'.repeat(500)}`,
    ).join('\n');

    const tail = GithubWholeJobLogExcerpt.tail({
      log: `${long}\n${wide}`,
      step: testStep,
    });

    expect(tail?.every((line) => line.length <= 601)).toBe(true);
    expect(Buffer.byteLength(tail?.join('\n') ?? '')).toBeLessThanOrEqual(
      12_000,
    );
    expect(tail?.at(-1)).toBe('é'.repeat(500));
  });
});
