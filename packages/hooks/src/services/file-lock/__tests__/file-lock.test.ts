import { mkdirSync, mkdtempSync } from 'node:fs';
import { readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type Interference,
  LateLockWaiter,
} from '#src/__tests__/support/file-lock/late-lock-waiter.js';
import { SessionLockTimeoutError } from '#src/errors.js';
import { FileLock } from '#src/services/file-lock/file-lock.js';

let directory: string;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'dash-lock-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

/**
 * The lock directory on disk, as a dead or overrunning holder would leave it. Each test passes the
 * lock path it captured, so work a timed-out test leaves running never touches a later test's directory.
 */
class LockFiles {
  static pathIn(lockDirectory: string): string {
    return path.join(lockDirectory, 'session.json.lock');
  }

  static async names(lockPath: string): Promise<string[]> {
    return (await readdir(lockPath).catch(() => [])).sort();
  }

  /** Dates every file in the lock an hour back, far past any stale threshold and any file-time granularity. */
  static async ageBeyondStale(lockPath: string): Promise<void> {
    const past = new Date(Date.now() - 60 * 60 * 1_000);
    for (const name of await LockFiles.names(lockPath)) {
      await utimes(path.join(lockPath, name), past, past);
    }
  }

  /** Generation 1 held and never released, an hour old. */
  static async leaveStale(lockPath: string): Promise<void> {
    await rm(lockPath, { recursive: true, force: true });
    await LockFiles.leaveLive(lockPath);
    await LockFiles.ageBeyondStale(lockPath);
  }

  /** Generation 1 held and never released, just now. */
  static async leaveLive(lockPath: string): Promise<void> {
    mkdirSync(lockPath, { recursive: true });
    await writeFile(path.join(lockPath, '1'), '');
  }

  /** A regular file at the lock path as dash-hooks 1.0 to 1.2 left it, last changed `ageMs` ago. */
  static async leaveLegacyFile(lockPath: string, ageMs: number): Promise<void> {
    await writeFile(lockPath, '');
    const past = new Date(Date.now() - ageMs);
    await utimes(lockPath, past, past);
  }

  /** The newest generation, undefined once released or when there is none. */
  static async heldGeneration(lockPath: string): Promise<number | undefined> {
    const names = await LockFiles.names(lockPath);
    const newest = Math.max(
      0,
      ...names.filter((name) => /^\d+$/.test(name)).map(Number),
    );

    return newest === 0 || names.includes(`${newest}.released`)
      ? undefined
      : newest;
  }
}

describe('FileLock stale takeover', () => {
  it('takes over a lock left behind by a process that died holding it', async () => {
    const lockPath = LockFiles.pathIn(directory);
    await LockFiles.leaveStale(lockPath);

    const held = await new FileLock({ lockPath }).hold(async () => 'held');

    expect(held).toBe('held');
    expect(await LockFiles.heldGeneration(lockPath)).toBeUndefined();
    expect(await LockFiles.names(lockPath)).toEqual(['2', '2.released']);
  });

  it.each([1, 2, 3, 4])(
    'never lets waiters that all find the same stale lock hold it at once, batch %i of 4',
    async () => {
      const lockPath = LockFiles.pathIn(directory);
      let active = 0;
      let mostActive = 0;

      for (let round = 0; round < 5; round += 1) {
        await LockFiles.leaveStale(lockPath);
        await Promise.all(
          Array.from({ length: 8 }, () =>
            new FileLock({ lockPath }).hold(async () => {
              active += 1;
              mostActive = Math.max(mostActive, active);
              await sleep(1);
              active -= 1;
            }),
          ),
        );
      }

      expect(mostActive).toBe(1);
      expect(await LockFiles.heldGeneration(lockPath)).toBeUndefined();
    },
  );

  it('leaves the next holder its lock when a holder that overran releases', async () => {
    const lockPath = LockFiles.pathIn(directory);
    let successorHolds = false;
    let releaseSuccessor = (): void => undefined;
    const successorReleased = new Promise<void>((resolve) => {
      releaseSuccessor = resolve;
    });
    let successor: Promise<void> | undefined;

    await new FileLock({ lockPath }).hold(async () => {
      await LockFiles.ageBeyondStale(lockPath);
      successor = new FileLock({ lockPath }).hold(async () => {
        successorHolds = true;
        await successorReleased;
      });
      while (!successorHolds) {
        await sleep(2);
      }
    });
    const heldAfterOverrunReleased = await LockFiles.heldGeneration(lockPath);
    releaseSuccessor();
    await successor;

    expect(heldAfterOverrunReleased).toBe(2);
    expect(await LockFiles.heldGeneration(lockPath)).toBeUndefined();
  });
});

/** A waiter that gets the lock the moment nobody holds it is well inside this; waiting out `staleMs` is not. */
const stallBoundMs = LateLockWaiter.STALE_MS / 2;

describe('FileLock waiters racing for one stale lock', () => {
  const cuts = Array.from({ length: 9 }, (_, cutAt) => cutAt);
  const interferences: Interference[] = [
    'holder releases',
    'third process waits',
    'third process takes over',
  ];

  describe.each(interferences)(
    'when a waiter acts late on a stale lock it saw and %s mid-way',
    (interference) => {
      it.each(cuts)(
        'leaves one holder at a time and no stall, cut after %i operations',
        async (cutAt) => {
          const outcome = await LateLockWaiter.run({
            lockPath: LockFiles.pathIn(directory),
            cutAt,
            interference,
          });

          expect(outcome.mostActive).toBe(1);
          expect(outcome.stalledMs).toBeLessThan(stallBoundMs);
        },
        15_000,
      );
    },
  );
});

describe('FileLock over a lock file an earlier version left', () => {
  it('takes over a regular-file lock older than staleMs', async () => {
    const lockPath = LockFiles.pathIn(directory);
    await LockFiles.leaveLegacyFile(lockPath, 60 * 60 * 1_000);

    const held = await new FileLock({ lockPath }).hold(async () => 'held');

    expect(held).toBe('held');
    expect(await LockFiles.names(lockPath)).toEqual(['1', '1.released']);
  });

  it('waits on a regular-file lock younger than staleMs and leaves it in place', async () => {
    const lockPath = LockFiles.pathIn(directory);
    await LockFiles.leaveLegacyFile(lockPath, 0);
    const lock = new FileLock({ lockPath, staleMs: 60_000, timeoutMs: 100 });

    await expect(lock.hold(async () => 'held')).rejects.toBeInstanceOf(
      SessionLockTimeoutError,
    );
    expect((await stat(lockPath)).isFile()).toBe(true);
  });

  it('takes the lock once a young regular-file lock goes stale', async () => {
    const lockPath = LockFiles.pathIn(directory);
    await LockFiles.leaveLegacyFile(lockPath, 0);
    const lock = new FileLock({ lockPath, staleMs: 150, timeoutMs: 5_000 });

    expect(await lock.hold(async () => 'held')).toBe('held');
  });
});

describe('FileLock timeout', () => {
  it('gives up on a lock that is not yet stale', async () => {
    const lockPath = LockFiles.pathIn(directory);
    await LockFiles.leaveLive(lockPath);
    const lock = new FileLock({ lockPath, staleMs: 60_000, timeoutMs: 100 });

    await expect(lock.hold(async () => 'held')).rejects.toBeInstanceOf(
      SessionLockTimeoutError,
    );
    expect(await LockFiles.heldGeneration(lockPath)).toBe(1);
  });
});
