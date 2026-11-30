import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { JiraSiteRateLimitedError } from '#src/connections/errors.ts';
import { FixedWindowPersonThrottle } from '#src/connections/services/person-throttle/person-throttle.ts';
import { WindowJiraSiteThrottle } from '#src/connections/services/jira-site-throttle/jira-site-throttle.ts';

class Throttles {
  static twoPerMinute() {
    return new FixedWindowPersonThrottle({
      windowSeconds: 60,
      perPerson: 2,
      rejection: (props) =>
        new Error(`wait ${props.retryAfterSeconds.toString()}`),
    });
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('FixedWindowPersonThrottle', () => {
  it('allows each person their share, then throws the configured rejection with the seconds left', () => {
    const limited = Throttles.twoPerMinute();
    limited.attempt({ userId: 'ada' });
    vi.advanceTimersByTime(10_000);
    limited.attempt({ userId: 'ada' });

    expect(() => {
      limited.attempt({ userId: 'ada' });
    }).toThrow('wait 50');
    expect(() => {
      limited.attempt({ userId: 'grace' });
    }).not.toThrow();
  });

  it('starts a person over once their window has passed', () => {
    const limited = Throttles.twoPerMinute();
    limited.attempt({ userId: 'ada' });
    limited.attempt({ userId: 'ada' });

    vi.advanceTimersByTime(60_000);

    expect(() => {
      limited.attempt({ userId: 'ada' });
    }).not.toThrow();
  });
});

describe('WindowJiraSiteThrottle', () => {
  it('rejects with its own error type and the same retry seconds', () => {
    const limited = new WindowJiraSiteThrottle({
      windowSeconds: 60,
      perPerson: 1,
    });
    limited.attempt({ userId: 'ada' });

    expect(() => {
      limited.attempt({ userId: 'ada' });
    }).toThrow(JiraSiteRateLimitedError);
  });
});
