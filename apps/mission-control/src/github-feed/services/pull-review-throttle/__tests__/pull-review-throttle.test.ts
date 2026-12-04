import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ReviewThrottledError } from '#src/github-feed/services/pull-review-submissions/pull-review-submission-errors.ts';
import { WindowPullReviewThrottle } from '#src/github-feed/services/pull-review-throttle/pull-review-throttle.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('WindowPullReviewThrottle', () => {
  it('allows twenty reviews in ten minutes and then rejects with the wait', () => {
    const throttle = new WindowPullReviewThrottle();
    for (let count = 0; count < 20; count += 1) {
      throttle.attempt({ userId: 'ada' });
    }

    vi.advanceTimersByTime(60_000);

    expect(() => {
      throttle.attempt({ userId: 'ada' });
    }).toThrow(ReviewThrottledError);
    expect(() => {
      throttle.attempt({ userId: 'ada' });
    }).toThrow(expect.objectContaining({ retryAfterSeconds: 540 }));
  });

  it('counts each person separately and starts again after the window', () => {
    const throttle = new WindowPullReviewThrottle({
      windowSeconds: 600,
      perPerson: 1,
    });
    throttle.attempt({ userId: 'ada' });
    throttle.attempt({ userId: 'grace' });

    vi.advanceTimersByTime(600_000);

    expect(() => {
      throttle.attempt({ userId: 'ada' });
    }).not.toThrow();
  });
});
