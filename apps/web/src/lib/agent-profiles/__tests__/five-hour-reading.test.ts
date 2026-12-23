import { describe, expect, it } from 'vitest';
import { FiveHourReading } from '#lib/agent-profiles/five-hour-reading.ts';
import type { FiveHour } from '#lib/api/claude-tokens/claude-token-contracts.ts';

const now = new Date('2026-03-01T12:00:00.000Z');
const ahead = '2026-03-01T14:00:00.000Z';

/** A reading whose window is still open unless a test says otherwise. */
class Reading {
  static of(changes: Partial<FiveHour>): FiveHour {
    return {
      utilization: 0.4,
      resetsAt: ahead,
      status: 'allowed',
      observedAt: '2026-03-01T11:00:00.000Z',
      ...changes,
    };
  }
}

describe('FiveHourReading', () => {
  it.each([
    [0.4, 40, 'ok'],
    [0.74, 74, 'ok'],
    [0.75, 75, 'warn'],
    [0.89, 89, 'warn'],
    [0.9, 90, 'bad'],
    [1.3, 100, 'bad'],
  ])('reads %s as %s%% and %s', (utilization, percent, tone) => {
    expect(FiveHourReading.of(Reading.of({ utilization }), now)).toEqual({
      percent,
      tone,
      resetsAt: ahead,
    });
  });

  it('has nothing to show before the first reading', () => {
    expect(FiveHourReading.of(null, now)).toBeNull();
  });

  it('empties the window once its reset time has passed', () => {
    const past = Reading.of({
      utilization: 0.95,
      status: 'rejected',
      resetsAt: '2026-03-01T12:00:00.000Z',
    });

    expect(FiveHourReading.of(past, now)).toEqual({
      percent: 0,
      tone: 'ok',
      resetsAt: null,
    });
  });

  it('is bad when rejected, whatever is used', () => {
    const rejected = Reading.of({ status: 'rejected' });

    expect(FiveHourReading.of(rejected, now)).toMatchObject({
      percent: 40,
      tone: 'bad',
    });
  });

  it('counts a rejected token with no utilization as full', () => {
    const rejected = Reading.of({ status: 'rejected', utilization: null });

    expect(FiveHourReading.of(rejected, now)?.percent).toBe(100);
  });

  it('gives no percentage when the reading has no utilization', () => {
    const unmeasured = Reading.of({ utilization: null });

    expect(FiveHourReading.of(unmeasured, now)).toEqual({
      percent: null,
      tone: 'ok',
      resetsAt: ahead,
    });
  });

  it('words the reset time on the viewer’s clock', () => {
    expect(FiveHourReading.resetLabel(ahead, 'America/New_York')).toBe(
      'Resets 9:00 AM',
    );
  });
});
