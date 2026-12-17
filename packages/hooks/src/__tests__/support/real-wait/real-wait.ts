/**
 * Waits on real I/O while a test's `setTimeout` and `Date` are faked, so it never advances fake
 * time. It paces and times every wait with the timers taken when this module loads, so a wait runs
 * in real time and leaves the processor to the thing it awaits.
 */
export class RealWait {
  private static readonly PAUSE_MS = 10;
  private static readonly REAL_SET_TIMEOUT = globalThis.setTimeout;
  private static readonly REAL_CLEAR_TIMEOUT = globalThis.clearTimeout;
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

  /**
   * Waits until `read` returns something other than `undefined`, and returns it. The limit covers
   * the whole wait, a `read` that never settles included.
   */
  static async untilFound<T>(
    read: () => T | undefined | Promise<T | undefined>,
    awaited: string,
    timeoutMs = 15_000,
  ): Promise<T> {
    const startedAt = RealWait.REAL_NOW();

    for (;;) {
      const remainingMs = Math.max(
        timeoutMs - (RealWait.REAL_NOW() - startedAt),
        0,
      );
      const found = await RealWait.within(
        (async () => read())(),
        awaited,
        remainingMs,
        timeoutMs,
      );
      if (found !== undefined) {
        return found;
      }
      if (RealWait.REAL_NOW() - startedAt >= timeoutMs) {
        throw new Error(RealWait.gaveUp(timeoutMs, awaited));
      }
      await RealWait.pause();
    }
  }

  /**
   * Waits for `promise` to settle, and fails naming `awaited` once `timeoutMs` of real time has
   * passed. The promise's own rejection passes on unchanged, and a promise that settles late
   * leaves nothing unhandled.
   */
  static async within<T>(
    promise: Promise<T>,
    awaited: string,
    timeoutMs = 15_000,
    reportedMs = timeoutMs,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const gaveUp = new Promise<never>((_resolve, reject) => {
      timer = RealWait.REAL_SET_TIMEOUT(() => {
        reject(new Error(RealWait.gaveUp(reportedMs, awaited)));
      }, timeoutMs);
    });

    try {
      return await Promise.race([promise, gaveUp]);
    } finally {
      RealWait.REAL_CLEAR_TIMEOUT(timer);
    }
  }

  private static gaveUp(timeoutMs: number, awaited: string): string {
    return `Gave up after ${timeoutMs} ms waiting for ${awaited}`;
  }

  private static pause(): Promise<void> {
    return new Promise((resolve) => {
      RealWait.REAL_SET_TIMEOUT(resolve, RealWait.PAUSE_MS);
    });
  }
}
