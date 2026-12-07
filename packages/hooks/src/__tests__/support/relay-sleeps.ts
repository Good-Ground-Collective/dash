import { vi } from 'vitest';

import { OutboxHeartbeatRelay } from '#src/services/heartbeat-relay/heartbeat-relay.js';

/**
 * Counts the relay's own poll and backoff sleeps in flight. Fake time may only move while one is,
 * because the global `setTimeout` is also undici's, and advancing on its ticks while a request
 * is on the wire runs fetch past its timeouts.
 */
export class RelaySleeps {
  private static readonly SLEEPING = { count: 0 };

  static get pending(): number {
    return RelaySleeps.SLEEPING.count;
  }

  /** Starts counting; `vi.restoreAllMocks` stops it. */
  static track(): void {
    RelaySleeps.SLEEPING.count = 0;
    // SAFETY: `sleep` is a private static method of the relay with exactly this signature.
    // eslint-disable-next-line preflight/no-chained-type-assertions -- reaching a private method needs the cast through unknown
    const relay = OutboxHeartbeatRelay as unknown as {
      sleep: (ms: number) => Promise<void>;
    };
    if (vi.isMockFunction(relay.sleep)) {
      vi.mocked(relay.sleep).mockRestore();
    }
    const sleep = relay.sleep.bind(relay);
    vi.spyOn(relay, 'sleep').mockImplementation(async (ms) => {
      RelaySleeps.SLEEPING.count += 1;
      try {
        await sleep(ms);
      } finally {
        RelaySleeps.SLEEPING.count -= 1;
      }
    });
  }
}
