import { describe, expect, it } from 'vitest';

import {
  type ClaudeTokenCandidate,
  ClaudeTokenRanking,
} from '#src/agent-profiles/definitions/claude-token-ranking/claude-token-ranking.ts';

const now = new Date('2026-03-01T12:00:00Z');
const later = new Date('2026-03-01T14:00:00Z');
const earlier = new Date('2026-03-01T10:00:00Z');
const fiveHoursAgo = new Date('2026-03-01T07:00:00Z');
const overFiveHoursAgo = new Date('2026-03-01T06:59:59Z');

class Candidates {
  static token(
    id: string,
    standing: Partial<ClaudeTokenCandidate> = {},
  ): ClaudeTokenCandidate {
    return {
      id,
      pinned: false,
      brokenAt: null,
      fiveHourUtilization: null,
      fiveHourResetsAt: null,
      rateLimitStatus: null,
      observedAt: null,
      lastUsedAt: null,
      ...standing,
    };
  }

  static used(utilization: number, resetsAt: Date = later) {
    return { fiveHourUtilization: utilization, fiveHourResetsAt: resetsAt };
  }

  static rejectedPin(
    standing: Partial<ClaudeTokenCandidate> = {},
  ): ClaudeTokenCandidate {
    return Candidates.token('pinned', {
      pinned: true,
      ...Candidates.used(1),
      rateLimitStatus: 'rejected',
      ...standing,
    });
  }

  static picked(...candidates: ClaudeTokenCandidate[]): string | null {
    return ClaudeTokenRanking.pick(candidates, now)?.id ?? null;
  }
}

describe('ClaudeTokenRanking', () => {
  it('takes a usable pinned token over one with more headroom', () => {
    expect(
      Candidates.picked(
        Candidates.token('spare'),
        Candidates.token('pinned', { pinned: true, ...Candidates.used(0.9) }),
      ),
    ).toBe('pinned');
  });

  it('falls back to the best other token while the pinned one is rejected', () => {
    expect(
      Candidates.picked(
        Candidates.rejectedPin(),
        Candidates.token('busy', Candidates.used(0.8)),
        Candidates.token('idle', Candidates.used(0.2)),
      ),
    ).toBe('idle');
  });

  it('takes nothing when the rejected pinned token has no usable stand-in', () => {
    expect(
      Candidates.picked(
        Candidates.rejectedPin(),
        Candidates.token('broken', { brokenAt: earlier }),
      ),
    ).toBeNull();
  });

  it('falls back to a rejected spare when the pin is rejected', () => {
    expect(
      Candidates.picked(
        Candidates.rejectedPin(),
        Candidates.token('spare', {
          rateLimitStatus: 'rejected',
          ...Candidates.used(1),
        }),
      ),
    ).toBe('spare');
  });

  it('takes the pinned token again once its reset has passed', () => {
    expect(
      Candidates.picked(
        Candidates.token('spare'),
        Candidates.rejectedPin({ fiveHourResetsAt: earlier }),
      ),
    ).toBe('pinned');
  });
});

describe('ClaudeTokenRanking by headroom', () => {
  it('takes the token with the most headroom', () => {
    expect(
      Candidates.picked(
        Candidates.token('busy', Candidates.used(0.8)),
        Candidates.token('idle', Candidates.used(0.2)),
      ),
    ).toBe('idle');
  });

  it('counts a token with no reading as full', () => {
    expect(
      Candidates.picked(
        Candidates.token('read', Candidates.used(0.1)),
        Candidates.token('unread'),
      ),
    ).toBe('unread');
  });

  it('counts a token whose window has reset as full', () => {
    expect(
      Candidates.picked(
        Candidates.token('current', Candidates.used(0.1)),
        Candidates.token('reset', {
          ...Candidates.used(1, earlier),
          rateLimitStatus: 'rejected',
        }),
      ),
    ).toBe('reset');
  });

  it('counts a rejected token as empty until it resets', () => {
    expect(
      Candidates.picked(
        Candidates.token('rejected', {
          ...Candidates.used(0.1),
          rateLimitStatus: 'rejected',
        }),
        Candidates.token('busy', Candidates.used(0.99)),
      ),
    ).toBe('busy');
  });

  it('still takes a rejected token when it is the only one', () => {
    expect(
      Candidates.picked(
        Candidates.token('rejected', { rateLimitStatus: 'rejected' }),
      ),
    ).toBe('rejected');
  });
});

describe('ClaudeTokenRanking after a rejection that names no reset', () => {
  it('holds a rejection that names no reset against the pinned token', () => {
    expect(
      Candidates.picked(
        Candidates.rejectedPin({
          fiveHourResetsAt: null,
          observedAt: fiveHoursAgo,
        }),
        Candidates.token('spare', Candidates.used(0.9)),
      ),
    ).toBe('spare');
  });

  it('takes a lone pinned token again five hours after a rejection that named no reset', () => {
    const pin = (observedAt: Date) =>
      Candidates.rejectedPin({ fiveHourResetsAt: null, observedAt });

    expect(Candidates.picked(pin(fiveHoursAgo))).toBeNull();
    expect(Candidates.picked(pin(overFiveHoursAgo))).toBe('pinned');
  });

  it('counts a token as full once a rejection that named no reset is over five hours old', () => {
    expect(
      Candidates.picked(
        Candidates.token('current', Candidates.used(0.1)),
        Candidates.token('lapsed', {
          fiveHourUtilization: 1,
          rateLimitStatus: 'rejected',
          observedAt: overFiveHoursAgo,
        }),
      ),
    ).toBe('lapsed');
  });

  it('keeps the utilization of an old reading that names no reset and rejected nothing', () => {
    expect(
      Candidates.picked(
        Candidates.token('current', Candidates.used(0.1)),
        Candidates.token('unnamed', {
          fiveHourUtilization: 0.5,
          rateLimitStatus: 'allowed',
          observedAt: overFiveHoursAgo,
        }),
      ),
    ).toBe('current');
  });
});

describe('ClaudeTokenRanking between tokens of equal standing', () => {
  it('breaks a tie with the token used longest ago, never used first', () => {
    const recent = Candidates.token('recent', { lastUsedAt: now });
    const stale = Candidates.token('stale', { lastUsedAt: earlier });

    expect(Candidates.picked(recent, stale)).toBe('stale');
    expect(Candidates.picked(recent, stale, Candidates.token('unused'))).toBe(
      'unused',
    );
  });

  it('skips broken tokens, pinned ones included', () => {
    const broken = Candidates.token('broken', {
      pinned: true,
      brokenAt: earlier,
    });

    expect(
      Candidates.picked(
        broken,
        Candidates.token('spare', Candidates.used(0.9)),
      ),
    ).toBe('spare');
    expect(Candidates.picked(broken)).toBeNull();
  });
});
