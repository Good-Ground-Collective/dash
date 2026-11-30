import { z } from 'zod';

import {
  type LockFileSystem,
  NodeLockFileSystem,
} from '#src/services/file-lock/lock-file-system.js';

const gatedLockFileSystemPropsSchema = z.object({
  cutAt: z
    .int()
    .nonnegative()
    .describe(
      'How many operations, counting the first that changes anything after one that only reads as 0, run before the lock is held at the cut.',
    ),
});

/**
 * The real file operations, held at two points so a test can run other processes' work in the gap a
 * lock waiter left between looking at the lock directory and acting on what it saw:
 *
 * 1. Just before the first operation that changes anything after one that only reads
 *    (`observed`, `resumeFromObservation`), while the waiter still holds its old view.
 * 2. Just before the `cutAt`-th operation from there on (`cut`, `resumeFromCut`).
 *
 * The points are positions among the lock's own operations, so this is independent of how many the
 * lock performs or in which order.
 */
export class GatedLockFileSystem implements LockFileSystem {
  readonly observed: Promise<void>;
  readonly cut: Promise<void>;

  private readonly inner = new NodeLockFileSystem();
  private readonly cutAt: number;
  private phase: 'watching' | 'observed' | 'counting' | 'cut' | 'free' =
    'watching';
  private counted = 0;
  private sawRead = false;
  private readonly reachedObservation = Promise.withResolvers<void>();
  private readonly reachedCut = Promise.withResolvers<void>();
  private readonly observationResumed = Promise.withResolvers<void>();
  private readonly cutResumed = Promise.withResolvers<void>();

  constructor(props: z.input<typeof gatedLockFileSystemPropsSchema>) {
    this.cutAt = gatedLockFileSystemPropsSchema.parse(props).cutAt;
    this.observed = this.reachedObservation.promise;
    this.cut = this.reachedCut.promise;
  }

  resumeFromObservation(): void {
    this.observationResumed.resolve();
  }

  resumeFromCut(): void {
    this.cutResumed.resolve();
  }

  async list(directory: string): Promise<string[] | undefined> {
    await this.before({ reads: true });
    return this.inner.list(directory);
  }

  async modifiedAt(file: string): Promise<number | undefined> {
    await this.before({ reads: true });
    return this.inner.modifiedAt(file);
  }

  async createExclusive(file: string): Promise<boolean> {
    await this.before({ reads: false });
    return this.inner.createExclusive(file);
  }

  async makeDirectory(directory: string): Promise<void> {
    await this.before({ reads: false });
    await this.inner.makeDirectory(directory);
  }

  async remove(file: string): Promise<void> {
    await this.before({ reads: false });
    await this.inner.remove(file);
  }

  private async before(operation: { reads: boolean }): Promise<void> {
    if (this.phase === 'watching') {
      if (operation.reads) {
        this.sawRead = true;
        return;
      }
      if (!this.sawRead) {
        return;
      }
      this.phase = 'observed';
      this.reachedObservation.resolve();
      await this.observationResumed.promise;
      this.phase = 'counting';
    }

    if (this.phase === 'counting') {
      if (this.counted < this.cutAt) {
        this.counted += 1;
        return;
      }
      this.phase = 'cut';
      this.reachedCut.resolve();
      await this.cutResumed.promise;
      this.phase = 'free';
    }
  }
}
