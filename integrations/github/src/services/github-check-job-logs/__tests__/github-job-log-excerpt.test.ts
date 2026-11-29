import { Buffer } from 'node:buffer';

import { describe, expect, it } from 'vitest';

import { GithubJobLogExcerpt } from '#src/services/github-check-job-logs/github-job-log-excerpt.ts';

describe('GithubJobLogExcerpt', () => {
  it('returns the last 40 lines from the selected step', () => {
    const log = Array.from(
      { length: 60 },
      (_, index) => `2026-11-26T10:00:05.1234567Z line ${String(index + 1)}`,
    ).join('\n');

    const tail = GithubJobLogExcerpt.tail({ log });

    expect(tail).toHaveLength(40);
    expect(tail?.[0]).toBe('line 21');
    expect(tail?.at(-1)).toBe('line 60');
  });

  it('strips timestamps and terminal escapes while keeping masked secrets', () => {
    const escape = String.fromCharCode(27);
    const log = [
      `﻿2026-11-26T10:00:05.1234567Z ${escape}[31;1mError:${escape}[0m token ***`,
      'continued with no timestamp',
      '2026-11-26T10:00:06.0000000Z ##[error]failed',
      '',
      '  ',
    ].join('\r\n');

    expect(GithubJobLogExcerpt.tail({ log })).toEqual([
      'Error: token ***',
      'continued with no timestamp',
      '##[error]failed',
    ]);
  });

  it('returns null for empty output', () => {
    expect(GithubJobLogExcerpt.tail({ log: '\n   \n' })).toBeNull();
  });

  it('caps long lines and the size of the whole tail', () => {
    const long = `2026-11-26T10:00:05.0000000Z ${'x'.repeat(5000)}`;
    const wide = Array.from(
      { length: 40 },
      () => `2026-11-26T10:00:06.0000000Z ${'é'.repeat(500)}`,
    ).join('\n');

    const tail = GithubJobLogExcerpt.tail({ log: `${long}\n${wide}` });

    expect(tail?.every((line) => line.length <= 601)).toBe(true);
    expect(Buffer.byteLength(tail?.join('\n') ?? '')).toBeLessThanOrEqual(
      12_000,
    );
    expect(tail?.at(-1)).toBe('é'.repeat(500));
  });

  it('caps a single oversized line', () => {
    const tail = GithubJobLogExcerpt.tail({ log: 'x'.repeat(5000) });
    expect(tail).toEqual(['x'.repeat(600) + '…']);
  });
});
