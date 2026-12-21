import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

/** The queries the sweep uses to find tasks whose bench went quiet, and how it ends them. */
export class SweepCases {
  static define(world: () => TaskWorld): void {
    SweepCases.findsLapsedLeases(world);
    SweepCases.findsTasksOverTime(world);
    SweepCases.findsOrphanedTasks(world);
    SweepCases.failsBySweep(world);
    SweepCases.cancelsTasks(world);
  }

  private static findsLapsedLeases(world: () => TaskWorld): void {
    it('returns held tasks whose lease has lapsed, and not renewed or queued ones', async () => {
      const lapsing = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });
      const renewed = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });
      await TaskQueueing.queue(world());
      await world().tasks.renew({
        taskId: renewed.id,
        claimId: TaskQueueing.claimIdOf(renewed),
        now: TaskFixtures.after(100),
      });

      expect(await world().tasks.lapsed(TaskFixtures.after(120))).toEqual([]);
      const lapsed = await world().tasks.lapsed(TaskFixtures.after(121));
      expect(lapsed.map((task) => task.id)).toEqual([lapsing.id]);
    });
  }

  private static findsTasksOverTime(world: () => TaskWorld): void {
    it('returns held tasks past thirty minutes and one lease after they started', async () => {
      const task = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });
      const limit = 30 * 60 + 120;

      expect(await world().tasks.overTime(TaskFixtures.after(limit))).toEqual(
        [],
      );
      const over = await world().tasks.overTime(TaskFixtures.after(limit + 1));
      expect(over.map((found) => found.id)).toEqual([task.id]);
    });
  }

  private static findsOrphanedTasks(world: () => TaskWorld): void {
    it('returns unfinished tasks whose bench was removed', async () => {
      const queued = await TaskQueueing.queue(world(), {
        benchId: taskIds.spareBench,
      });
      const held = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
        benchId: taskIds.graceBench,
      });
      await TaskQueueing.queue(world());
      await world().tasks.finish({
        taskId: held.id,
        claimId: TaskQueueing.claimIdOf(held),
        outcome: 'done',
        now: TaskFixtures.after(5),
      });
      const running = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(6),
        benchId: taskIds.graceBench,
      });
      await world().removeBench(taskIds.spareBench);
      await world().removeBench(taskIds.graceBench);

      const orphaned = await world().tasks.orphaned();

      expect(orphaned.map((task) => task.id).sort()).toEqual(
        [queued.id, running.id].sort(),
      );
    });
  }

  private static failsBySweep(world: () => TaskWorld): void {
    it('fails an unfinished task and leaves the lost bench no way to report on it', async () => {
      const task = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });

      const failed = await world().tasks.failBySweep({
        taskId: task.id,
        reason: 'bench_lost',
        state: 'failed',
        now: TaskFixtures.after(300),
      });
      expect(failed).toMatchObject({
        state: 'failed',
        failureReason: 'bench_lost',
        endedAt: TaskFixtures.after(300),
        claimId: null,
        leaseExpiresAt: null,
      });

      const late = await world().tasks.finish({
        taskId: task.id,
        claimId: TaskQueueing.claimIdOf(task),
        outcome: 'done',
        now: TaskFixtures.after(301),
      });
      expect(late).toEqual({ kind: 'lease_lost' });
      expect(
        await world().tasks.failBySweep({
          taskId: task.id,
          reason: 'time_limit',
          state: 'failed',
          now: TaskFixtures.after(302),
        }),
      ).toBeNull();
    });
  }

  private static cancelsTasks(world: () => TaskWorld): void {
    it('cancels a queued task, and notes the first cancel request on a held one', async () => {
      const queued = await TaskQueueing.queue(world());
      const held = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });

      const cancelled = await world().tasks.cancelQueued(
        queued.id,
        TaskFixtures.after(10),
      );
      expect(cancelled).toMatchObject({
        state: 'cancelled',
        endedAt: TaskFixtures.after(10),
      });
      expect(
        await world().tasks.cancelQueued(held.id, TaskFixtures.after(11)),
      ).toBe(null);

      await world().tasks.requestCancel(held.id, TaskFixtures.after(20));
      const again = await world().tasks.requestCancel(
        held.id,
        TaskFixtures.after(30),
      );
      expect(again).toMatchObject({
        state: 'running',
        cancelRequestedAt: TaskFixtures.after(20),
      });
      expect(
        await world().tasks.requestCancel(queued.id, TaskFixtures.after(40)),
      ).toBe(null);
    });
  }
}
