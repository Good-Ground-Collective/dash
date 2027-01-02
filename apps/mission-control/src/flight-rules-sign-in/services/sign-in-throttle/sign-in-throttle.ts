import { SignInThrottledError } from '#src/flight-rules-sign-in/errors.ts';
import { signInStateLifetimeSeconds } from '#src/flight-rules-sign-in/services/sign-in-state/sign-in-state.ts';
import { signInTicketLifetimeSeconds } from '#src/flight-rules-sign-in/services/sign-in-ticket/sign-in-ticket.ts';

/**
 * `start`, `callback` and `token` count every caller together, because behind the proxy all
 * callers share one address. `ticket` counts the exchanges of one sign-in. Its window outlasts
 * every ticket of that sign-in: a replayed callback makes tickets for as long as the state lives.
 */
const limits = {
  start: { max: 120, windowSeconds: 60 },
  callback: { max: 120, windowSeconds: 60 },
  token: { max: 60, windowSeconds: 60 },
  ticket: {
    max: 5,
    windowSeconds: signInStateLifetimeSeconds + signInTicketLifetimeSeconds,
  },
} as const;

export type SignInCount =
  | { limit: 'start' | 'callback' | 'token' }
  | { limit: 'ticket'; nonce: string };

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
      key: count.limit === 'ticket' ? `ticket:${count.nonce}` : count.limit,
    }));
    const fullUntil = keyed.flatMap(({ key, max }) => {
      const window = this.windows.get(key);
      return window !== undefined && window.calls >= max ? [window.endsAt] : [];
    });
    if (fullUntil.length > 0) {
      throw new SignInThrottledError({
        retryAfterSeconds: Math.ceil((Math.max(...fullUntil) - now) / 1000),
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

  private prune(now: number): void {
    for (const [key, window] of this.windows) {
      if (window.endsAt <= now) {
        this.windows.delete(key);
      }
    }
  }
}
