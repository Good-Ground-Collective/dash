import type { ExclusionCounter } from '#src/__tests__/support/file-lock/exclusion-counter.js';
import type { FileLock } from '#src/services/file-lock/file-lock.js';

/** One process taking a lock: holds it until `release`, or lets go at once when it isn't blocked. */
export class LockHolder {
  readonly entered: Promise<void>;
  readonly finished: Promise<void>;
  enteredAt: number | undefined;

  private readonly blockedUntilReleased = Promise.withResolvers<void>();

  constructor(props: {
    lock: FileLock;
    blocked: boolean;
    exclusion: ExclusionCounter | undefined;
  }) {
    const { lock, blocked, exclusion } = props;
    if (!blocked) {
      this.release();
    }
    let reachEntered = (): void => undefined;
    this.entered = new Promise((resolve) => {
      reachEntered = resolve;
    });

    this.finished = lock.hold(async () => {
      exclusion?.enter();
      this.enteredAt = performance.now();
      reachEntered();
      await this.blockedUntilReleased.promise;
      exclusion?.leave();
    });
  }

  release(): void {
    this.blockedUntilReleased.resolve();
  }
}
