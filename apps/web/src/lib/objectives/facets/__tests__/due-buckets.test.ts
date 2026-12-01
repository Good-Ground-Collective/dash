import { describe, expect, it } from 'vitest';
import { DueBuckets } from '#lib/objectives/facets/due-buckets.ts';

describe('DueBuckets.today', () => {
  it('is the calendar day in the person’s zone, not the server’s', () => {
    const now = new Date('2026-12-02T03:30:00Z');

    expect(DueBuckets.today({ now, timeZone: 'UTC' })).toBe('2026-12-02');
    expect(DueBuckets.today({ now, timeZone: 'America/Los_Angeles' })).toBe(
      '2026-12-01',
    );
    expect(DueBuckets.today({ now, timeZone: 'Pacific/Auckland' })).toBe(
      '2026-12-02',
    );
  });

  it('reads an unknown zone as UTC', () => {
    expect(
      DueBuckets.today({
        now: new Date('2026-12-02T03:30:00Z'),
        timeZone: 'Not/AZone',
      }),
    ).toBe('2026-12-02');
  });
});

describe('DueBuckets.of', () => {
  const today = '2026-12-02';

  it.each([
    [null, 'none'],
    ['2026-12-01', 'overdue'],
    ['2026-12-02', 'week'],
    ['2026-12-06', 'week'],
    ['2026-12-07', 'later'],
  ])('puts %s on Wednesday 2 December in %s', (dueDate, bucket) => {
    expect(DueBuckets.of({ dueDate, today })).toBe(bucket);
  });

  it('ends the week on a Sunday, including when today is one', () => {
    expect(DueBuckets.weekEnd('2026-12-06')).toBe('2026-12-06');
    expect(DueBuckets.weekEnd('2026-12-07')).toBe('2026-12-13');
  });
});
