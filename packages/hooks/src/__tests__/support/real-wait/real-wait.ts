/**
 * Waits on real I/O while a test's `setTimeout` and `Date` are faked, so it never advances fake
 * time. It paces and times every wait with the timers taken when this module loads, so a wait runs
 * in real time and leaves the processor to the thing it awaits.
 */
export class RealWait {
  private static readonly DEFAULT_TIMEOUT_MS = 15_000;
  private static readonly PAUSE_MS = 10;
  private static readonly REAL_SET_TIMEOUT = globalThis.setTimeout;
  private static readonly REAL_CLEAR_TIMEOUT = globalThis.clearTimeout;
  private static readonly REAL_NOW = performance.now.bind(performance);

  /** Waits until `condition` is true, and fails naming `awaited` once `timeoutMs` of real time has passed. */
  static async until(
    condition: () => boolean | Promise<boolean>,
    awaited: string,
    timeoutMs = RealWait.DEFAULT_TIMEOUT_MS,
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
    timeoutMs = RealWait.DEFAULT_TIMEOUT_MS,
  ): Promise<T> {
    const startedAt = RealWait.REAL_NOW();

    for (;;) {
      const found = await RealWait.race({
        promise: RealWait.readOnce(read),
        awaited,
        remainingMs: Math.max(timeoutMs - (RealWait.REAL_NOW() - startedAt), 0),
        limitMs: timeoutMs,
      });
      if (found !== undefined) {
        return found;
      }
      if (RealWait.REAL_NOW() - startedAt >= timeoutMs) {
        throw new Error(RealWait.gaveUpMessage(timeoutMs, awaited));
      }
      await RealWait.pause();
    }
  }

  /**
   * Waits for `promise` to settle, and fails naming `awaited` once `timeoutMs` of real time has
   * passed. The promise's own rejection passes on unchanged, and a promise that settles late
   * leaves nothing unhandled.
   */
  static within<T>(
    promise: Promise<T>,
    awaited: string,
    timeoutMs = RealWait.DEFAULT_TIMEOUT_MS,
  ): Promise<T> {
    return RealWait.race({
      promise,
      awaited,
      remainingMs: timeoutMs,
      limitMs: timeoutMs,
    });
  }

  /** Races `promise` against a real timer of `remainingMs`, and clears the timer once either is done. */
  private static async race<T>(props: {
    promise: Promise<T>;
    awaited: string;
    remainingMs: number;
    limitMs: number;
  }): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const gaveUp = new Promise<never>((_resolve, reject) => {
      timer = RealWait.REAL_SET_TIMEOUT(() => {
        reject(new Error(RealWait.gaveUpMessage(props.limitMs, props.awaited)));
      }, props.remainingMs);
    });

    try {
      return await Promise.race([props.promise, gaveUp]);
    } finally {
      RealWait.REAL_CLEAR_TIMEOUT(timer);
    }
  }

  /** Runs `read` as an async call, so one that throws at once rejects like one that rejects later. */
  private static async readOnce<T>(
    read: () => T | undefined | Promise<T | undefined>,
  ): Promise<T | undefined> {
    return read();
  }

  private static gaveUpMessage(limitMs: number, awaited: string): string {
    return `Gave up after ${limitMs} ms waiting for ${awaited}`;
  }

  private static pause(): Promise<void> {
    return new Promise((resolve) => {
      RealWait.REAL_SET_TIMEOUT(resolve, RealWait.PAUSE_MS);
    });
  }
}
