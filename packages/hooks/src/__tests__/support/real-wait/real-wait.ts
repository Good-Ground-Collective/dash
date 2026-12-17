/**
 * Waits on real I/O while a test's `setTimeout` and `Date` are faked, so it never advances fake
 * time. It pauses between checks with the `setTimeout` and `performance.now` taken when this module
 * loads, so a wait is paced and timed in real time and leaves the processor to the thing it awaits.
 */
export class RealWait {
  private static readonly PAUSE_MS = 10;
  private static readonly REAL_SET_TIMEOUT = globalThis.setTimeout;
  private static readonly REAL_NOW = performance.now.bind(performance);

  /** Waits until `condition` is true, and fails naming `awaited` once `timeoutMs` of real time has passed. */
  static async until(
    condition: () => boolean | Promise<boolean>,
    awaited: string,
    timeoutMs = 15_000,
  ): Promise<void> {
    await RealWait.untilFound(
      async () => ((await condition()) ? true : undefined),
      awaited,
      timeoutMs,
    );
  }

  /** Waits until `read` returns something other than `undefined`, and returns it. */
  static async untilFound<T>(
    read: () => T | undefined | Promise<T | undefined>,
    awaited: string,
    timeoutMs = 15_000,
  ): Promise<T> {
    const startedAt = RealWait.REAL_NOW();

    for (;;) {
      const found = await read();
      if (found !== undefined) {
        return found;
      }
      if (RealWait.REAL_NOW() - startedAt >= timeoutMs) {
        throw new Error(`Gave up after ${timeoutMs} ms waiting for ${awaited}`);
      }
      await RealWait.pause();
    }
  }

  private static pause(): Promise<void> {
    return new Promise((resolve) => {
      RealWait.REAL_SET_TIMEOUT(resolve, RealWait.PAUSE_MS);
    });
  }
}
