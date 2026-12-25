import { describe, expect, it } from 'vitest';

import { WorkingDays } from '#src/objectives/services/objective-attention/working-days.ts';

/** 2026-11-20 is a Friday. */
class Span {
  static workingDays(from: string, to: string, timeZone = 'UTC'): number {
    return WorkingDays.between({
      from: new Date(from),
      to: new Date(to),
      timeZone,
    });
  }
}

describe('WorkingDays.between', () => {
  it.each([
    ['the same day', '2026-11-23T01:00:00Z', '2026-11-23T23:00:00Z', 0],
    ['Monday to Thursday', '2026-11-23T12:00:00Z', '2026-11-26T12:00:00Z', 3],
    ['Friday to Monday', '2026-11-20T12:00:00Z', '2026-11-23T12:00:00Z', 1],
    ['Friday to Wednesday', '2026-11-20T12:00:00Z', '2026-11-25T12:00:00Z', 3],
    ['Saturday to Sunday', '2026-11-21T12:00:00Z', '2026-11-22T12:00:00Z', 0],
    ['two weeks', '2026-11-13T12:00:00Z', '2026-11-27T12:00:00Z', 10],
  ])('counts %s', (_label, from, to, days) => {
    expect(Span.workingDays(from, to)).toBe(days);
  });

  it('counts by the dates where the person is', () => {
    const from = '2026-11-23T02:00:00Z';
    const to = '2026-11-25T20:00:00Z';

    expect(Span.workingDays(from, to, 'UTC')).toBe(2);
    expect(Span.workingDays(from, to, 'America/Los_Angeles')).toBe(2 + 1);
    expect(Span.workingDays(from, to, 'Asia/Tokyo')).toBe(3);
  });
});

describe('WorkingDays dates', () => {
  it('reads the date in the zone, either side of midnight', () => {
    const instant = new Date('2026-11-26T03:00:00Z');

    expect(WorkingDays.dateIn({ instant, timeZone: 'America/New_York' })).toBe(
      '2026-11-25',
    );
    expect(WorkingDays.dateIn({ instant, timeZone: 'Europe/London' })).toBe(
      '2026-11-26',
    );
  });

  it('counts calendar days across a daylight saving change', () => {
    expect(WorkingDays.daysBetween('2026-10-31', '2026-11-02')).toBe(2);
  });
});
