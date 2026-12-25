import type { AbortReason } from '#src/run/definitions/abort-reason/abort-reason.ts';

const maxTimerDelayMs = 2_147_483_647;

/** One abort controller with the reason it fired, a time limit and a promise that settles on abort. */
export class RunAbort {
  readonly controller = new AbortController();
  readonly aborted: Promise<AbortReason>;
  private readonly deferred = Promise.withResolvers<AbortReason>();
  private firedReason: AbortReason | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor() {
    this.aborted = this.deferred.promise;
  }

  get reason(): AbortReason | null {
    return this.firedReason;
  }

  cancel(): void {
    this.fire('cancelled');
  }

  startTimer(timeoutMs: number): void {
    this.timer = setTimeout(
      () => {
        this.fire('timed_out');
      },
      Math.min(Math.max(0, timeoutMs), maxTimerDelayMs),
    );
  }

  stop(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /**
   * Aborts the signal to end the session's SDK process without counting the run as aborted:
   * `reason` stays null and `aborted` does not settle, so the run keeps the outcome it earned.
   */
  endSession(): void {
    this.stop();
    this.controller.abort();
  }

  private fire(reason: AbortReason): void {
    if (this.firedReason !== null) {
      return;
    }
    this.firedReason = reason;
    this.stop();
    this.deferred.resolve(reason);
    this.controller.abort();
  }
}
