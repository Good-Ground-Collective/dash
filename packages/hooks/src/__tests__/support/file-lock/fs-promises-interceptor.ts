import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire, syncBuiltinESMExports } from 'node:module';

import { z } from 'zod';

/** Runs before an intercepted operation, which waits for it; `reads` is true when the operation only reads. */
type OnOperation = (reads: boolean) => Promise<void>;

const fsPromisesInterceptorPropsSchema = z.object({
  onOperation: z
    .custom<OnOperation>()
    .describe('Called before each operation begun inside `run`.'),
});

export type FsPromisesInterceptorProps = z.input<
  typeof fsPromisesInterceptorPropsSchema
>;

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
 * Wraps the real `node:fs/promises` functions, which every module reaches through the same named
 * imports once `syncBuiltinESMExports` runs, so code under test performs real file operations while a
 * test decides when each one may start. Only operations begun inside `run` reach `onOperation`,
 * through an `AsyncLocalStorage` store; every other caller runs the real operations untouched.
 *
 * The wrapping is process-wide and shared: the first `install` puts it in place and the last
 * `uninstall` puts the real functions back.
 */
export class AsyncLocalFsPromisesInterceptor {
  private readonly onOperation: OnOperation;

  constructor(props: FsPromisesInterceptorProps) {
    const valid = fsPromisesInterceptorPropsSchema.parse(props);

    this.onOperation = valid.onOperation;
  }

  /** Runs `start` so every file operation it begins, however late, reaches this interceptor's `onOperation`. */
  run<T>(start: () => T): T {
    return AsyncLocalFsPromisesInterceptor.SCOPE.run(this, start);
  }

  install(): void {
    AsyncLocalFsPromisesInterceptor.INSTALLS.count += 1;
    if (AsyncLocalFsPromisesInterceptor.INSTALLS.count > 1) {
      return;
    }

    const fsPromises = AsyncLocalFsPromisesInterceptor.fsPromises();
    // SAFETY: the keys of `operations` are exactly the `OperationName`s.
    for (const name of Object.keys(operations) as OperationName[]) {
      const original = fsPromises[name];
      AsyncLocalFsPromisesInterceptor.ORIGINALS.set(name, original);
      fsPromises[name] = async function (...args: never[]) {
        await AsyncLocalFsPromisesInterceptor.SCOPE.getStore()?.onOperation(
          AsyncLocalFsPromisesInterceptor.readsOnly(name, args[1]),
        );
        return original(...args);
      };
    }
    syncBuiltinESMExports();
  }

  uninstall(): void {
    AsyncLocalFsPromisesInterceptor.INSTALLS.count -= 1;
    if (AsyncLocalFsPromisesInterceptor.INSTALLS.count > 0) {
      return;
    }

    const fsPromises = AsyncLocalFsPromisesInterceptor.fsPromises();
    for (const [name, original] of AsyncLocalFsPromisesInterceptor.ORIGINALS) {
      fsPromises[name] = original;
    }
    AsyncLocalFsPromisesInterceptor.ORIGINALS.clear();
    syncBuiltinESMExports();
  }

  private static readonly SCOPE =
    new AsyncLocalStorage<AsyncLocalFsPromisesInterceptor>();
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
}
