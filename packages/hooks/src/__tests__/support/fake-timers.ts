import { setImmediate as nextTurn } from 'node:timers/promises';

import { vi } from 'vitest';

import { RelaySleeps } from '#src/__tests__/support/relay-sleeps.js';
import type { RelayOutcome } from '#src/services/heartbeat-relay/heartbeat-relay.js';

/**
 * Moves fake time forward one timer at a time, only while the relay is sleeping between polls or
 * backoffs, with real turns of the event loop before each step so its I/O finishes first. A hung
 * relay fails with a message, not a test timeout. `MAX_STEPS` bounds the fired timers for a relay
 * that never exits, which is independent of the machine. `MAX_IDLE_MS` is real time on the machine
 * and applies to each idle stretch, one with the relay neither sleeping nor settled, for a relay
 * waiting on I/O that never finishes. It is kept under the test timeout in vitest.config.ts, and
 * generous so a busy runner does not trip it on a healthy test.
 */
export class FakeTimers {
  private static readonly MAX_STEPS = 1_000;
  private static readonly MAX_IDLE_MS = 15_000;

  static async runUntil<T>(work: Promise<T>): Promise<T> {
    for (let fired = 0; ; fired += 1) {
      if (!(await FakeTimers.untilRelaySleeps(work))) {
        return work;
      }
      if (fired >= FakeTimers.MAX_STEPS) {
        throw new Error(
          `Relay still running after ${FakeTimers.MAX_STEPS} fired timers; it looks hung.`,
        );
      }
      await vi.advanceTimersToNextTimerAsync();
    }
  }

  /** Lets `count` turns of the event loop pass, with fake time standing still. */
  static async untilTurnsPass(count: number): Promise<void> {
    for (let turn = 0; turn < count; turn += 1) {
      await nextTurn();
    }
  }

  /** Fires `count` timers, then returns once the next one is pending, leaving it unfired. */
  static async fire(
    running: Promise<RelayOutcome>,
    count: number,
  ): Promise<void> {
    for (let fired = 0; ; fired += 1) {
      if (!(await FakeTimers.untilRelaySleeps(running))) {
        const [outcome] = await Promise.allSettled([running]);
        if (outcome?.status === 'rejected') {
          throw new Error(
            `Relay rejected after ${fired} of ${count} timers fired: ${String(outcome.reason)}`,
            { cause: outcome.reason },
          );
        }
        throw new Error(
          `Relay settled after ${fired} of ${count} timers fired, with the next still to come.`,
        );
      }
      if (fired === count) {
        return;
      }
      await vi.advanceTimersToNextTimerAsync();
    }
  }

  /**
   * Whether the relay is sleeping on a fake timer, or false once `work` has settled; rejects when
   * neither happens within `MAX_IDLE_MS`.
   */
  private static async untilRelaySleeps(
    work: Promise<unknown>,
  ): Promise<boolean> {
    let settled = false;
    const markSettled = (): void => {
      settled = true;
    };
    work.then(markSettled, markSettled);

    const idleSince = performance.now();
    for (;;) {
      await nextTurn();
      if (settled) {
        return false;
      }
      if (RelaySleeps.pending > 0) {
        return true;
      }
      if (performance.now() - idleSince >= FakeTimers.MAX_IDLE_MS) {
        throw new Error(
          `Relay had no timer pending for ${FakeTimers.MAX_IDLE_MS} ms; it looks hung waiting on I/O.`,
        );
      }
    }
  }
}
