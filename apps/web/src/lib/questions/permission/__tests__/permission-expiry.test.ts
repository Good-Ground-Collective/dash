import { describe, expect, it } from 'vitest';
import { PermissionExpiry } from '#lib/questions/permission/permission-expiry.ts';

const expiresAt = new Date('2026-12-11T12:15:00.000Z');

class At {
  static of(offsetMs: number): Date {
    return new Date(expiresAt.getTime() + offsetMs);
  }
}

describe('PermissionExpiry isPast', () => {
  it('is past from expiresAt on and not before', () => {
    expect(PermissionExpiry.isPast({ expiresAt, now: At.of(-1) })).toBe(false);
    expect(PermissionExpiry.isPast({ expiresAt, now: At.of(0) })).toBe(true);
    expect(PermissionExpiry.isPast({ expiresAt, now: At.of(5000) })).toBe(true);
  });
});

describe('PermissionExpiry timeLeft', () => {
  it.each([
    [-15 * 60_000 - 32_000, '15m 32s left'],
    [-60_000, '1m 00s left'],
    [-59_000, '59s left'],
    [-1, '1s left'],
    [0, 'Expired'],
    [30_000, 'Expired'],
  ])('reads %d ms from expiry as %s', (offset, words) => {
    expect(PermissionExpiry.timeLeft({ expiresAt, now: At.of(offset) })).toBe(
      words,
    );
  });
});

describe('PermissionExpiry closedByExpiry', () => {
  it('reads a close after expiresAt as the ask running out', () => {
    expect(
      PermissionExpiry.closedByExpiry({ expiresAt, closedAt: At.of(2000) }),
    ).toBe(true);
  });

  it('reads a close just before expiresAt as the ask running out, as clocks differ a little', () => {
    expect(
      PermissionExpiry.closedByExpiry({
        expiresAt,
        closedAt: At.of(-PermissionExpiry.CLOCK_SKEW_MS),
      }),
    ).toBe(true);
  });

  it('reads a close with time to spare as the agent withdrawing it', () => {
    expect(
      PermissionExpiry.closedByExpiry({ expiresAt, closedAt: At.of(-60_000) }),
    ).toBe(false);
  });
});
