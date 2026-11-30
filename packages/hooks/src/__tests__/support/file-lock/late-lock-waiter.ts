import { setTimeout as sleep } from 'node:timers/promises';

import { ExclusionCounter } from '#src/__tests__/support/file-lock/exclusion-counter.js';
import { GatedLockFileSystem } from '#src/__tests__/support/file-lock/gated-lock-file-system.js';
import { LockHolder } from '#src/__tests__/support/file-lock/lock-holder.js';
import { ShiftedClock } from '#src/__tests__/support/file-lock/shifted-clock.js';
import { FileLock } from '#src/services/file-lock/file-lock.js';
import {
  type LockFileSystem,
  NodeLockFileSystem,
} from '#src/services/file-lock/lock-file-system.js';

export type Interference =
  'holder releases' | 'third process waits' | 'third process takes over';

export type LateWaiterOutcome = {
  /** Most pieces of work inside the lock at once, among the waiter and the processes that took it after the dead holder. */
  mostActive: number;
  /** How long the waiter took to get the lock once nobody else held it. */
  stalledMs: number;
};

/**
 * A waiter finds a lock stale and acts on it late. By then a second process has taken the lock over
 * from the dead holder, and at the point the waiter is held (`cutAt` operations into acting) the
 * second one lets go, or a third process asks for the lock, or both. The waiter is only held between
 * its own file operations, so this exercises whatever order of operations the lock uses, and the
 * outcome is decided by the state on disk, not by timing: the short wait only gives a wrongly
 * admitted process the chance to show itself.
 */
export class LateLockWaiter {
  private readonly exclusion = new ExclusionCounter();
  private readonly clock = new ShiftedClock();
  private readonly holders: LockHolder[] = [];
  private readonly files: GatedLockFileSystem;
  private readonly lockPath: string;
  private waiter: LockHolder | undefined;
  private second: LockHolder | undefined;

  constructor(props: { lockPath: string; cutAt: number }) {
    this.lockPath = props.lockPath;
    this.files = new GatedLockFileSystem({ cutAt: props.cutAt });
  }

  private start(props: {
    blocked: boolean;
    files: LockFileSystem;
    tracked: boolean;
  }): LockHolder {
    const holder = new LockHolder({
      lock: new FileLock({
        lockPath: this.lockPath,
        staleMs: LateLockWaiter.STALE_MS,
        timeoutMs: 5_000,
        files: props.files,
      }),
      blocked: props.blocked,
      exclusion: props.tracked ? this.exclusion : undefined,
    });
    this.holders.push(holder);
    return holder;
  }

  /** Leaves a dead holder, has the waiter see it, lets a second process take over, then holds the waiter at the cut. */
  private async reachCut(): Promise<void> {
    const dead = this.start({
      blocked: true,
      files: new NodeLockFileSystem(),
      tracked: false,
    });
    await dead.entered;

    this.clock.shiftByAnHour();
    this.waiter = this.start({
      blocked: false,
      files: this.files,
      tracked: true,
    });
    await this.files.observed;

    this.second = this.start({
      blocked: true,
      files: new NodeLockFileSystem(),
      tracked: true,
    });
    await this.second.entered;
    this.clock.reset();

    this.files.resumeFromObservation();
    await this.files.cut;
  }

  private async interfere(
    interference: Interference,
  ): Promise<LateWaiterOutcome> {
    if (interference === 'holder releases') {
      return this.letGoOfSecond();
    }
    return interference === 'third process waits'
      ? this.askForLockWhileSecondHolds()
      : this.takeLockAfterSecondLetsGo();
  }

  private async letGoOfSecond(): Promise<LateWaiterOutcome> {
    this.second?.release();
    await this.second?.finished;
    const released = performance.now();
    this.files.resumeFromCut();
    await this.waiter?.entered;

    return this.outcome(released);
  }

  private async askForLockWhileSecondHolds(): Promise<LateWaiterOutcome> {
    const third = this.start({
      blocked: true,
      files: new NodeLockFileSystem(),
      tracked: true,
    });
    await Promise.race([third.entered, sleep(LateLockWaiter.WINDOW_MS)]);
    this.files.resumeFromCut();
    this.second?.release();
    third.release();
    await Promise.all(this.holders.slice(1).map((holder) => holder.finished));

    return this.outcome(performance.now());
  }

  private async takeLockAfterSecondLetsGo(): Promise<LateWaiterOutcome> {
    this.second?.release();
    await this.second?.finished;
    const third = this.start({
      blocked: true,
      files: new NodeLockFileSystem(),
      tracked: true,
    });
    await third.entered;
    this.files.resumeFromCut();
    await sleep(LateLockWaiter.WINDOW_MS);
    const released = performance.now();
    third.release();
    await this.waiter?.entered;

    return this.outcome(released);
  }

  private outcome(since: number): LateWaiterOutcome {
    return {
      mostActive: this.exclusion.mostActive,
      stalledMs: (this.waiter?.enteredAt ?? since) - since,
    };
  }

  private async finish(): Promise<void> {
    this.files.resumeFromObservation();
    this.files.resumeFromCut();
    for (const holder of this.holders) {
      holder.release();
    }
    await Promise.allSettled(this.holders.map((holder) => holder.finished));
  }

  static readonly STALE_MS = 1_000;
  static readonly WINDOW_MS = 100;

  static async run(props: {
    lockPath: string;
    cutAt: number;
    interference: Interference;
  }): Promise<LateWaiterOutcome> {
    const scenario = new LateLockWaiter(props);

    try {
      await scenario.reachCut();
      return await scenario.interfere(props.interference);
    } finally {
      await scenario.finish();
    }
  }
}
