import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ReviewPicksRateLimitedError } from '#src/review-picks/errors.ts';
import { WindowReviewPickReevaluationThrottle } from '#src/review-picks/services/review-pick-reevaluation-throttle/review-pick-reevaluation-throttle.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('WindowReviewPickReevaluationThrottle', () => {
  it('allows each person their share, then refuses with the seconds left', () => {
    const throttle = new WindowReviewPickReevaluationThrottle({
      windowSeconds: 60,
      perPerson: 2,
    });
    throttle.attempt({ userId: 'ada' });
    throttle.attempt({ userId: 'ada' });
    vi.advanceTimersByTime(20_000);

    expect(() => {
      throttle.attempt({ userId: 'ada' });
    }).toThrow(
      expect.objectContaining({
        name: 'ReviewPicksRateLimitedError',
        retryAfterSeconds: 40,
      }),
    );
    expect(() => {
      throttle.attempt({ userId: 'grace' });
    }).not.toThrow();
  });

  it('allows a person again once their window has passed', () => {
    const throttle = new WindowReviewPickReevaluationThrottle({
      windowSeconds: 60,
      perPerson: 1,
    });
    throttle.attempt({ userId: 'ada' });
    expect(() => {
      throttle.attempt({ userId: 'ada' });
    }).toThrow(ReviewPicksRateLimitedError);

    vi.advanceTimersByTime(60_000);

    expect(() => {
      throttle.attempt({ userId: 'ada' });
    }).not.toThrow();
  });

  it('defaults to five a person every ten minutes', () => {
    const throttle = new WindowReviewPickReevaluationThrottle();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      throttle.attempt({ userId: 'ada' });
    }

    expect(() => {
      throttle.attempt({ userId: 'ada' });
    }).toThrow(expect.objectContaining({ retryAfterSeconds: 600 }));
  });
});
