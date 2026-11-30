import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { z } from 'zod';

import { SessionLockTimeoutError } from '#src/errors.js';
import { NodeLockFileSystem } from '#src/services/file-lock/lock-file-system.js';

const fileLockPropsSchema = z.object({
  lockPath: z.string().min(1),
  staleMs: z
    .int()
    .positive()
    .default(2_000)
    .describe(
      'A lock whose file is older than this belongs to a process that died holding it.',
    ),
  timeoutMs: z.int().positive().default(2_500),
});

const leaseEntry = /^(\d+)(\.released)?$/;

export type FileLockProps = z.input<typeof fileLockPropsSchema>;

/** Runs work while holding a lock that other processes respect. */
export interface ProcessLock {
  hold<T>(work: () => Promise<T>): Promise<T>;
}

/** The newest lease in a lock directory, and whether its holder let go of it. */
type NewestLease = {
  generation: number;
  released: boolean;
  /** When an earlier version's regular-file lock sits at the lock path, which holds no lease of this scheme. */
  legacyModifiedAt: number | undefined;
};

/**
 * A lock shared by separate hook processes, kept as a directory of numbered leases. Lease `N` is
 * created with `O_EXCL`, which fails if it exists, so only one process ever holds generation `N`,
 * and the newest generation is the lock. A process takes the lock by creating the generation after
 * the newest one, once that one is released or older than `staleMs`. A lease older than `staleMs`
 * belongs to a process that died holding it, such as a hook Claude Code killed at its timeout.
 *
 * Nothing is moved aside, put back or deleted on another process's behalf. A holder lets go by
 * adding `N.released` beside its own lease, a file only it creates. A process that acts late on a
 * lock it saw long ago, after others took and released it, may create a generation that is no longer
 * the newest, and then deletes only the lease it just created. A process that holds the newest
 * generation deletes the older ones, which are superseded and can't be held again.
 *
 * Versions before this scheme kept the lock as one regular file at the lock path. One left behind by
 * a process that died is migrated: removed once older than `staleMs`, and until then the lock counts
 * as held. That removal is the only one of a file the remover did not create, and it applies to the
 * old scheme's files alone, never to a lease directory.
 */
export class FileLock implements ProcessLock {
  private readonly lockPath: string;
  private readonly staleMs: number;
  private readonly timeoutMs: number;
  private readonly files = new NodeLockFileSystem();

  constructor(props: FileLockProps) {
    const valid = fileLockPropsSchema.parse(props);

    this.lockPath = valid.lockPath;
    this.staleMs = valid.staleMs;
    this.timeoutMs = valid.timeoutMs;
  }

  async hold<T>(work: () => Promise<T>): Promise<T> {
    const generation = await this.acquire();

    try {
      return await work();
    } finally {
      await this.release(generation);
    }
  }

  private async acquire(): Promise<number> {
    const started = performance.now();

    for (let attempt = 0; ; attempt += 1) {
      const generation = await this.tryAcquire();
      if (generation !== undefined) {
        return generation;
      }

      const waitedMs = Math.round(performance.now() - started);
      if (waitedMs > this.timeoutMs) {
        throw new SessionLockTimeoutError({
          lockPath: this.lockPath,
          waitedMs,
        });
      }
      await sleep(Math.min(2 + attempt, 20) + Math.random() * 3);
    }
  }

  /** Takes the generation after the newest one if that one is free, and answers the generation held. */
  private async tryAcquire(): Promise<number | undefined> {
    const newest = await this.newest();
    if (newest.legacyModifiedAt !== undefined) {
      await this.clearLegacy(newest.legacyModifiedAt);
      return undefined;
    }
    if (!(await this.isFree(newest))) {
      return undefined;
    }

    const generation = newest.generation + 1;
    if (!(await this.files.createExclusive(this.leasePath(generation)))) {
      return undefined;
    }

    if ((await this.newest()).generation !== generation) {
      await this.files.remove(this.leasePath(generation));
      return undefined;
    }
    await this.removeOlderThan(generation);
    return generation;
  }

  /** Removes an earlier version's lock file once its holder must be dead; a younger one stays and the lock reads as held. */
  private async clearLegacy(modifiedAt: number): Promise<void> {
    if (Date.now() - modifiedAt > this.staleMs) {
      await this.files.remove(this.lockPath);
    }
  }

  private async isFree(newest: NewestLease): Promise<boolean> {
    if (newest.generation === 0 || newest.released) {
      return true;
    }

    const modifiedAt = await this.files.modifiedAt(
      this.leasePath(newest.generation),
    );
    return modifiedAt !== undefined && Date.now() - modifiedAt > this.staleMs;
  }

  /** Creates the lock directory when it is missing, which reads as no generation yet. */
  private async newest(): Promise<NewestLease> {
    const listing = await this.files.list(this.lockPath);
    if (listing.kind === 'missing') {
      await this.files.makeDirectory(this.lockPath);
      return { generation: 0, released: false, legacyModifiedAt: undefined };
    }
    if (listing.kind === 'legacy-file') {
      return {
        generation: 0,
        released: false,
        legacyModifiedAt: listing.modifiedAt,
      };
    }

    const leases = new Set<number>();
    const released = new Set<number>();
    for (const name of listing.names) {
      const match = leaseEntry.exec(name);
      if (match?.[1] !== undefined) {
        (match[2] === undefined ? leases : released).add(Number(match[1]));
      }
    }
    const generation = Math.max(0, ...leases);

    return {
      generation,
      released: released.has(generation),
      legacyModifiedAt: undefined,
    };
  }

  /** Marks the holder's own generation released. A holder that overran and was superseded marks one nobody reads. */
  private async release(generation: number): Promise<void> {
    await this.files.createExclusive(`${this.leasePath(generation)}.released`);
  }

  private async removeOlderThan(generation: number): Promise<void> {
    const listing = await this.files.list(this.lockPath);
    const names = listing.kind === 'directory' ? listing.names : [];
    for (const name of names) {
      const match = leaseEntry.exec(name);
      if (match?.[1] !== undefined && Number(match[1]) < generation) {
        await this.files.remove(path.join(this.lockPath, name));
      }
    }
  }

  private leasePath(generation: number): string {
    return path.join(this.lockPath, String(generation));
  }
}
