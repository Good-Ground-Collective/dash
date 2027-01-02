import type { SignInStep } from '#src/flight-rules-sign-in/contracts/sign-in-step.ts';
import { SignInThrottledError } from '#src/flight-rules-sign-in/errors.ts';
import { signInStateLifetimeSeconds } from '#src/flight-rules-sign-in/services/sign-in-state/sign-in-state.ts';
import { signInTicketLifetimeSeconds } from '#src/flight-rules-sign-in/services/sign-in-ticket/sign-in-ticket.ts';

/**
 * `start`, `callback`, `token` and `renewal` count every caller together, because behind the
 * proxy all callers share one address. `ticket` counts the exchanges of one sign-in. Its window
 * outlasts every ticket of that sign-in: a replayed callback makes tickets for as long as the
 * state lives. `login` counts the renewals of one login, by the id its renewed logins keep.
 */
const limits = {
  start: { step: 'sign-in', max: 120, windowSeconds: 60 },
  callback: { step: 'sign-in', max: 120, windowSeconds: 60 },
  token: { step: 'sign-in', max: 60, windowSeconds: 60 },
  ticket: {
    step: 'sign-in',
    max: 5,
    windowSeconds: signInStateLifetimeSeconds + signInTicketLifetimeSeconds,
  },
  renewal: { step: 'renewal', max: 300, windowSeconds: 60 },
  login: { step: 'renewal', max: 10, windowSeconds: 15 * 60 },
} as const satisfies Record<
  string,
  { step: SignInStep; max: number; windowSeconds: number }
>;

export type SignInCount =
  | { limit: 'start' | 'callback' | 'token' | 'renewal' }
  | { limit: 'ticket'; nonce: string }
  | { limit: 'login'; loginId: string };

export interface SignInThrottle {
  /** Counts one call against each of `counts`. When any of them is full, counts nothing and throws `SignInThrottledError`. */
  count(counts: readonly SignInCount[]): void;
}

interface Window {
  endsAt: number;
  calls: number;
}

/** Fixed windows in memory. Mission Control runs as one process, and a restart resets them. */
export class WindowSignInThrottle implements SignInThrottle {
  private readonly windows = new Map<string, Window>();

  count(counts: readonly SignInCount[]): void {
    const now = Date.now();
    this.prune(now);

    const keyed = counts.map((count) => ({
      ...limits[count.limit],
      key: this.keyOf(count),
    }));
    const full = keyed.flatMap(({ key, max, step }) => {
      const window = this.windows.get(key);
      return window !== undefined && window.calls >= max
        ? [{ step, endsAt: window.endsAt }]
        : [];
    });
    const [firstFull] = full;
    if (firstFull !== undefined) {
      const openAt = Math.max(...full.map(({ endsAt }) => endsAt));
      throw new SignInThrottledError({
        step: firstFull.step,
        retryAfterSeconds: Math.ceil((openAt - now) / 1000),
      });
    }

    for (const { key, windowSeconds } of keyed) {
      const window = this.windows.get(key);
      if (window === undefined) {
        this.windows.set(key, { endsAt: now + windowSeconds * 1000, calls: 1 });
      } else {
        window.calls += 1;
      }
    }
  }

  private keyOf(count: SignInCount): string {
    if (count.limit === 'ticket') {
      return `ticket:${count.nonce}`;
    }
    if (count.limit === 'login') {
      return `login:${count.loginId}`;
    }
    return count.limit;
  }

  private prune(now: number): void {
    for (const [key, window] of this.windows) {
      if (window.endsAt <= now) {
        this.windows.delete(key);
      }
    }
  }
}
