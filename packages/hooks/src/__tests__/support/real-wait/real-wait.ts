import { setImmediate as nextTurn } from 'node:timers/promises';

/** Waits on real I/O while a test's `setTimeout` and `Date` are faked, so it never advances fake time. */
export class RealWait {
  static async until(
    condition: () => boolean | Promise<boolean>,
    awaited: string,
    timeoutMs = 3_000,
  ): Promise<void> {
    const startedAt = performance.now();

    while (!(await condition())) {
      if (performance.now() - startedAt >= timeoutMs) {
        throw new Error(`Gave up after ${timeoutMs} ms waiting for ${awaited}`);
      }
      await nextTurn();
    }
  }
}
