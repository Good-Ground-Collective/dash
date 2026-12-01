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
    'judges a bench last heard at %s as %s',
    (lastReportedAt, kind) => {
      expect(BenchPresence.of({ lastReportedAt, now })).toBe(kind);
    },
  );

  it('labels each kind', () => {
    expect(BenchPresence.label('online')).toBe('Online');
    expect(BenchPresence.label('offline')).toBe('Offline');
    expect(BenchPresence.label('never')).toBe('Never reported');
  });
});
