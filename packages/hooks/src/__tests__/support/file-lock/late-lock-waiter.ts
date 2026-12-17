import { setTimeout as sleep } from 'node:timers/promises';

import { z } from 'zod';

import { ExclusionCounter } from '#src/__tests__/support/file-lock/exclusion-counter.js';
import { LockHolder } from '#src/__tests__/support/file-lock/lock-holder.js';
import { ShiftedClock } from '#src/__tests__/support/file-lock/shifted-clock.js';
import { WaiterGate } from '#src/__tests__/support/file-lock/waiter-gate.js';
import { FileLock } from '#src/services/file-lock/file-lock.js';

const lateLockWaiterPropsSchema = z.object({
  lockPath: z.string().min(1),
  cutAt: z
    .int()
    .nonnegative()
    .describe(
      "How many of the waiter's operations after observing the lock run before it is held.",
    ),
  interference: z.enum([
    'holder releases',
    'third process waits',
    'third process takes over',
  ]),
});

export type LateLockWaiterProps = z.input<typeof lateLockWaiterPropsSchema>;

export type Interference = LateLockWaiterProps['interference'];

/** The waiter held at the cut, and the second process holding the lock it took over from the dead holder. */
type Contenders = { waiter: LockHolder; second: LockHolder };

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
  private readonly gate: WaiterGate;
  private readonly lockPath: string;
  private readonly interference: Interference;

  constructor(props: LateLockWaiterProps) {
    const valid = lateLockWaiterPropsSchema.parse(props);

    this.lockPath = valid.lockPath;
    this.interference = valid.interference;
    this.gate = new WaiterGate({ cutAt: valid.cutAt });
  }

  private start(props: {
    blocked: boolean;
    gated: boolean;
    tracked: boolean;
  }): LockHolder {
    const create = (): LockHolder =>
      new LockHolder({
        lock: new FileLock({
          lockPath: this.lockPath,
          staleMs: LateLockWaiter.STALE_MS,
          timeoutMs: 5_000,
        }),
        blocked: props.blocked,
        exclusion: props.tracked ? this.exclusion : undefined,
      });
    const holder = props.gated ? this.gate.run(create) : create();
    this.holders.push(holder);
    return holder;
  }

  /** Leaves a dead holder, has the waiter see it, lets a second process take over, then holds the waiter at the cut. */
  private async reachCut(): Promise<Contenders> {
    const dead = this.start({
      blocked: true,
      gated: false,
      tracked: false,
    });
    await dead.untilEntered();

    this.clock.shiftByAnHour();
    const waiter = this.start({
      blocked: false,
      gated: true,
      tracked: true,
    });
    await this.gate.observed();

    const second = this.start({
      blocked: true,
      gated: false,
      tracked: true,
    });
    await second.untilEntered();
    this.clock.reset();

    this.gate.resumeFromObservation();
    await this.gate.cut(waiter.finished);
    return { waiter, second };
  }

  private async interfere(contenders: Contenders): Promise<LateWaiterOutcome> {
    if (this.interference === 'holder releases') {
      return this.letGoOfSecond(contenders);
    }
    return this.interference === 'third process waits'
      ? this.askForLockWhileSecondHolds(contenders)
      : this.takeLockAfterSecondLetsGo(contenders);
  }

  private async letGoOfSecond({
    waiter,
    second,
  }: Contenders): Promise<LateWaiterOutcome> {
    second.release();
    await second.finished;
    const released = performance.now();
    this.gate.resumeFromCut();
    await waiter.untilEntered();

    return this.outcome(waiter, released);
  }

  private async askForLockWhileSecondHolds({
    waiter,
    second,
  }: Contenders): Promise<LateWaiterOutcome> {
    const third = this.start({
      blocked: true,
      gated: false,
      tracked: true,
    });
    await Promise.race([third.entered, sleep(LateLockWaiter.WINDOW_MS)]);
    this.gate.resumeFromCut();
    second.release();
    third.release();
    await Promise.all([second.finished, third.finished]);
    const released = performance.now();
    await waiter.finished;

    return this.outcome(waiter, released);
  }

  private async takeLockAfterSecondLetsGo({
    waiter,
    second,
  }: Contenders): Promise<LateWaiterOutcome> {
    second.release();
    await second.finished;
    const third = this.start({
      blocked: true,
      gated: false,
      tracked: true,
    });
    await third.untilEntered();
    this.gate.resumeFromCut();
    await sleep(LateLockWaiter.WINDOW_MS);
    const released = performance.now();
    third.release();
    await waiter.untilEntered();

    return this.outcome(waiter, released);
  }

  /** Throws when the waiter never got the lock, so no scenario can pass with a stall it never measured. */
  private outcome(waiter: LockHolder, since: number): LateWaiterOutcome {
    if (waiter.enteredAt === undefined) {
      throw new Error(
        `The late waiter never took the lock when ${this.interference}.`,
      );
    }

    return {
      mostActive: this.exclusion.mostActive,
      stalledMs: waiter.enteredAt - since,
    };
  }

  private async finish(): Promise<void> {
    this.gate.dispose();
    for (const holder of this.holders) {
      holder.release();
    }
    await Promise.allSettled(this.holders.map((holder) => holder.finished));
  }

  static readonly STALE_MS = 1_000;
  static readonly WINDOW_MS = 100;

  static async run(props: LateLockWaiterProps): Promise<LateWaiterOutcome> {
    const scenario = new LateLockWaiter(props);

    try {
      return await scenario.interfere(await scenario.reachCut());
    } finally {
      await scenario.finish();
    }
  }
}
