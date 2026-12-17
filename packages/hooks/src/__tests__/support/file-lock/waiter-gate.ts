import { z } from 'zod';

import { AsyncLocalFsPromisesInterceptor } from '#src/__tests__/support/file-lock/fs-promises-interceptor.js';

const waiterGatePropsSchema = z.object({
  cutAt: z
    .int()
    .nonnegative()
    .describe(
      'How many operations, counting the first that changes anything after one that only reads as 0, run before the lock is held at the cut.',
    ),
  patienceMs: z
    .int()
    .positive()
    .default(15_000)
    .describe(
      'How long to wait for the waiter to reach a held point before failing, so a waiter that never gets there fails the test instead of hanging it.',
    ),
});

/**
 * Holds one lock waiter at two points between its own file operations, so a test can run other
 * processes' work in the gap the waiter left between looking at the lock and acting on what it saw:
 *
 * 1. Just before the first operation that changes anything after one that only reads
 *    (`observed`, `resumeFromObservation`), while the waiter still holds its old view.
 * 2. Just before the `cutAt`-th operation from there on (`cut`, `resumeFromCut`).
 *
 * The points are positions among the waiter's own operations, so they apply to whatever
 * implementation of the lock is under test, however many operations it performs and in whatever
 * order. The gate sees the waiter's operations through an `AsyncLocalFsPromisesInterceptor`, so it
 * holds only calls made inside `run`; every other process runs the real operations untouched.
 * Call `dispose` to put the real functions back.
 */
export class WaiterGate {
  private readonly cutAt: number;
  private readonly patienceMs: number;
  private readonly interceptor = new AsyncLocalFsPromisesInterceptor({
    onOperation: (reads) => this.before(reads),
  });
  private phase: 'watching' | 'observed' | 'counting' | 'cut' | 'free' =
    'watching';
  private counted = 0;
  private sawRead = false;
  private readonly reachedObservation = Promise.withResolvers<void>();
  private readonly reachedCut = Promise.withResolvers<void>();
  private readonly observationResumed = Promise.withResolvers<void>();
  private readonly cutResumed = Promise.withResolvers<void>();

  constructor(props: z.input<typeof waiterGatePropsSchema>) {
    const valid = waiterGatePropsSchema.parse(props);

    this.cutAt = valid.cutAt;
    this.patienceMs = valid.patienceMs;
    this.interceptor.install();
  }

  /** Runs `start` so every file operation it begins, however late, belongs to this gate's waiter. */
  run<T>(start: () => T): T {
    return this.interceptor.run(start);
  }

  /** Settles once the waiter is held with its old view; rejects when it never gets there. */
  observed(): Promise<void> {
    return this.within(this.reachedObservation.promise, 'observing the lock');
  }

  /**
   * Settles once the waiter is held at the cut, or as soon as `otherwise` settles because the waiter
   * ran out of operations first; rejects when neither happens in time.
   */
  cut(otherwise: Promise<unknown>): Promise<void> {
    return this.within(
      Promise.race([this.reachedCut.promise, otherwise]),
      `reaching operation ${String(this.cutAt)} after observing the lock`,
    );
  }

  resumeFromObservation(): void {
    this.observationResumed.resolve();
  }

  resumeFromCut(): void {
    this.cutResumed.resolve();
  }

  dispose(): void {
    this.resumeFromObservation();
    this.resumeFromCut();
    this.interceptor.uninstall();
  }

  private async within(reached: Promise<unknown>, what: string): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const patience = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(
          new Error(
            `The waiter never finished ${what} within ${String(this.patienceMs)} ms.`,
          ),
        );
      }, this.patienceMs);
    });

    try {
      await Promise.race([reached, patience]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async before(reads: boolean): Promise<void> {
    if (this.phase === 'watching') {
      if (reads) {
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
