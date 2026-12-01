import { describe, expect, it } from 'vitest';
import { BenchPresence } from '#lib/benches/bench-presence.ts';

const now = new Date('2026-11-30T12:00:00.000Z');

describe('BenchPresence.of', () => {
  it.each([
    ['2026-11-30T11:59:30.000Z', 'online'],
    ['2026-11-30T11:55:00.000Z', 'online'],
    ['2026-11-30T11:54:59.000Z', 'offline'],
    [null, 'never'],
  ] as const)(
    'judges a bench on the default interval last heard at %s as %s',
    (lastReportedAt, kind) => {
      expect(
        BenchPresence.of({ lastReportedAt, samplingIntervalSeconds: 30, now }),
      ).toBe(kind);
    },
  );

  it('judges a bench with no known interval like one on the default', () => {
    expect(
      BenchPresence.of({
        lastReportedAt: '2026-11-30T11:54:59.000Z',
        samplingIntervalSeconds: null,
        now,
      }),
    ).toBe('offline');
  });

  it.each([
    ['2026-11-30T11:10:00.000Z', 'online'],
    ['2026-11-30T09:30:00.000Z', 'online'],
    ['2026-11-30T09:29:59.000Z', 'offline'],
  ] as const)(
    'judges a bench sampling every 3600 seconds last heard at %s as %s',
    (lastReportedAt, kind) => {
      expect(
        BenchPresence.of({
          lastReportedAt,
          samplingIntervalSeconds: 3600,
          now,
        }),
      ).toBe(kind);
    },
  );

  it('labels each kind', () => {
    expect(BenchPresence.label('online')).toBe('Online');
    expect(BenchPresence.label('offline')).toBe('Offline');
    expect(BenchPresence.label('never')).toBe('Never reported');
  });
});
