import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire, syncBuiltinESMExports } from 'node:module';

import { z } from 'zod';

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
    .default(3_000)
    .describe(
      'How long to wait for the waiter to reach a held point before failing, so a waiter that never gets there fails the test instead of hanging it.',
    ),
});

type Operation = (...args: never[]) => Promise<object | string | void>;

/** A mutable view of `node:fs/promises`, the same object every named import of it is read from. */
type FsPromises = Record<OperationName, Operation>;

/** How each `node:fs/promises` function a lock can be built from counts: opening reads unless it creates. */
const operations = {
  readdir: 'reads',
  stat: 'reads',
  lstat: 'reads',
  readFile: 'reads',
  open: 'reads unless it creates',
  mkdir: 'changes',
  writeFile: 'changes',
  link: 'changes',
  rename: 'changes',
  rm: 'changes',
  unlink: 'changes',
} as const;

type OperationName = keyof typeof operations;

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
 * order. The gate wraps the real `node:fs/promises` functions, which every implementation reaches
 * through the same named imports, and holds only calls made inside `run`, through an
 * `AsyncLocalStorage` store; every other process runs the real operations untouched.
 * Call `dispose` to put the real functions back.
 */
export class WaiterGate {
  private readonly cutAt: number;
  private readonly patienceMs: number;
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
    WaiterGate.install();
  }

  /** Runs `start` so every file operation it begins, however late, belongs to this gate's waiter. */
  run<T>(start: () => T): T {
    return WaiterGate.GATED.run(this, start);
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
    WaiterGate.uninstall();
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

  private static readonly GATED = new AsyncLocalStorage<WaiterGate>();
  private static readonly ORIGINALS = new Map<OperationName, Operation>();
  private static readonly INSTALLS = { count: 0 };

  private static fsPromises(): FsPromises {
    // SAFETY: `node:fs/promises` exports every function named in `operations` on a writable CommonJS object.
    return createRequire(import.meta.url)('node:fs/promises') as FsPromises;
  }

  private static readsOnly(
    name: OperationName,
    flag: string | undefined,
  ): boolean {
    const kind = operations[name];
    if (kind === 'reads unless it creates') {
      return flag === undefined || flag === 'r';
    }
    return kind === 'reads';
  }

  private static install(): void {
    WaiterGate.INSTALLS.count += 1;
    if (WaiterGate.INSTALLS.count > 1) {
      return;
    }

    const fsPromises = WaiterGate.fsPromises();
    // SAFETY: the keys of `operations` are exactly the `OperationName`s.
    for (const name of Object.keys(operations) as OperationName[]) {
      const original = fsPromises[name];
      WaiterGate.ORIGINALS.set(name, original);
      fsPromises[name] = async function (...args: never[]) {
        await WaiterGate.GATED.getStore()?.before(
          WaiterGate.readsOnly(name, args[1]),
        );
        return original(...args);
      };
    }
    syncBuiltinESMExports();
  }

  private static uninstall(): void {
    WaiterGate.INSTALLS.count -= 1;
    if (WaiterGate.INSTALLS.count > 0) {
      return;
    }

    const fsPromises = WaiterGate.fsPromises();
    for (const [name, original] of WaiterGate.ORIGINALS) {
      fsPromises[name] = original;
    }
    WaiterGate.ORIGINALS.clear();
    syncBuiltinESMExports();
  }
}
