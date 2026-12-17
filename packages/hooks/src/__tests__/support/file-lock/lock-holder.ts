import { z } from 'zod';

import { ExclusionCounter } from '#src/__tests__/support/file-lock/exclusion-counter.js';
import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { FileLock } from '#src/services/file-lock/file-lock.js';

const lockHolderPropsSchema = z.object({
  lock: z.instanceof(FileLock),
  blocked: z
    .boolean()
    .describe('Whether the holder keeps the lock until `release`.'),
  exclusion: z.instanceof(ExclusionCounter).optional(),
});

export type LockHolderProps = z.input<typeof lockHolderPropsSchema>;

/** One process taking a lock: holds it until `release`, or lets go at once when it isn't blocked. */
export class LockHolder {
  readonly entered: Promise<void>;
  readonly finished: Promise<void>;
  enteredAt: number | undefined;

  private readonly blockedUntilReleased = Promise.withResolvers<void>();

  constructor(props: LockHolderProps) {
    const { lock, blocked, exclusion } = lockHolderPropsSchema.parse(props);

    if (!blocked) {
      this.release();
    }

    const reachedEntry = Promise.withResolvers<void>();
    this.entered = reachedEntry.promise;

    this.finished = lock.hold(async () => {
      exclusion?.enter();
      this.enteredAt = performance.now();
      reachedEntry.resolve();
      await this.blockedUntilReleased.promise;
      exclusion?.leave();
    });
  }

  /** Waits until this process holds the lock, and fails naming the wait if it never does. */
  async untilEntered(): Promise<void> {
    await RealWait.until(
      () => this.enteredAt !== undefined,
      'a lock holder to take the lock',
    );
  }

  release(): void {
    this.blockedUntilReleased.resolve();
  }
}
