import { describe, expect, it } from 'vitest';
import { GithubGuestExpiry } from '#lib/connections/github-guest-expiry.ts';

const now = new Date('2026-12-01T12:00:00Z');

class Expiring {
  /** The warning on a token that stops working `hours` from `now`. */
  static in(hours: number) {
    return GithubGuestExpiry.warning({
      expiresAt: new Date(now.getTime() + hours * 3_600_000).toISOString(),
      now,
    });
  }
}

describe('GithubGuestExpiry', () => {
  it('says nothing of a token that never expires', () => {
    expect(GithubGuestExpiry.warning({ expiresAt: null, now })).toBeNull();
  });

  it('says nothing of a token with more than 14 days left', () => {
    expect(Expiring.in(14 * 24 + 1)).toBeNull();
  });

  it('warns 14 days ahead, counting whole days left', () => {
    expect(Expiring.in(14 * 24)).toEqual({
      kind: 'soon',
      message: 'This token expires in 14 days.',
      remedy:
        'Before then, create a new token, remove this organization and add it again with the new token.',
    });
    expect(Expiring.in(30)).toMatchObject({
      message: expect.stringContaining('expires in 2 days'),
    });
  });

  it('says the last day is one day', () => {
    expect(Expiring.in(5)).toMatchObject({
      kind: 'soon',
      message: expect.stringContaining('expires in 1 day.'),
    });
  });

  it('says a token past its time has expired', () => {
    expect(Expiring.in(-1)).toMatchObject({
      kind: 'expired',
      message: expect.stringContaining('has expired'),
    });
  });
});
