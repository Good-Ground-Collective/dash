import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** The queries the sweep uses to find tasks whose bench went quiet, and how it ends them. */
export class SweepCases {
  static define(world: () => TaskWorld): void {
    SweepCases.findsLapsedLeases(world);
    SweepCases.findsTasksOverTime(world);
    SweepCases.findsOrphanedTasks(world);
    SweepCases.failsBySweep(world);
    SweepCases.cancelsTasks(world);
    SweepCases.cancelsOnlyOwnTasks(world);
    SweepCases.sparesRenewedTasks(world);
    SweepCases.findsQueuedWithBench(world);
    SweepCases.sparesClaimedTasksWhenOnlyQueuedMayFail(world);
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
        workspaceId: foundingWorkspaceId,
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
        ownerUserId: taskIds.grace,
      });
      await TaskQueueing.queue(world());
      await world().tasks.finish({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.graceBench,
        taskId: held.id,
        claimId: TaskQueueing.claimIdOf(held),
        outcome: 'done',
        now: TaskFixtures.after(5),
      });
      const running = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(6),
        benchId: taskIds.graceBench,
        ownerUserId: taskIds.grace,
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
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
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

      const cancelled = await world().tasks.cancelQueued({
        workspaceId: foundingWorkspaceId,
        taskId: queued.id,
        now: TaskFixtures.after(10),
      });
      expect(cancelled).toMatchObject({
        state: 'cancelled',
        endedAt: TaskFixtures.after(10),
      });
      expect(
        await world().tasks.cancelQueued({
          workspaceId: foundingWorkspaceId,
          taskId: held.id,
          now: TaskFixtures.after(11),
        }),
      ).toBe(null);

      await world().tasks.requestCancel({
        workspaceId: foundingWorkspaceId,
        taskId: held.id,
        now: TaskFixtures.after(20),
      });
      const again = await world().tasks.requestCancel({
        workspaceId: foundingWorkspaceId,
        taskId: held.id,
        now: TaskFixtures.after(30),
      });
      expect(again).toMatchObject({
        state: 'running',
        cancelRequestedAt: TaskFixtures.after(20),
      });
      expect(
        await world().tasks.requestCancel({
          workspaceId: foundingWorkspaceId,
          taskId: queued.id,
          now: TaskFixtures.after(40),
        }),
      ).toBe(null);
    });
  }

  private static cancelsOnlyOwnTasks(world: () => TaskWorld): void {
    it('leaves a task alone when another workspace asks to cancel it, and cancels it for its own', async () => {
      const queued = await TaskQueueing.queue(world());
      const held = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });
      const elsewhere = {
        workspaceId: taskIds.otherWorkspace,
        now: TaskFixtures.after(5),
      };

      expect(
        await world().tasks.cancelQueued({ ...elsewhere, taskId: queued.id }),
      ).toBeNull();
      expect(
        await world().tasks.requestCancel({ ...elsewhere, taskId: held.id }),
      ).toBeNull();
      expect(
        await world().tasks.find({
          workspaceId: foundingWorkspaceId,
          taskId: queued.id,
        }),
      ).toEqual(queued);
      expect(
        await world().tasks.find({
          workspaceId: foundingWorkspaceId,
          taskId: held.id,
        }),
      ).toEqual(held);

      const own = {
        workspaceId: foundingWorkspaceId,
        now: TaskFixtures.after(6),
      };
      expect(
        await world().tasks.cancelQueued({ ...own, taskId: queued.id }),
      ).toMatchObject({ state: 'cancelled' });
      expect(
        await world().tasks.requestCancel({ ...own, taskId: held.id }),
      ).toMatchObject({ cancelRequestedAt: TaskFixtures.after(6) });
    });
  }

  private static sparesRenewedTasks(world: () => TaskWorld): void {
    it('leaves a task running when its bench renewed after the sweep read it', async () => {
      const task = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });
      const readAt = TaskFixtures.after(121);
      const [lapsed] = await world().tasks.lapsed(readAt);
      expect(lapsed?.id).toBe(task.id);
      await world().tasks.renew({
        workspaceId: foundingWorkspaceId,
        taskId: task.id,
        claimId: TaskQueueing.claimIdOf(task),
        now: readAt,
      });

      const spared = await world().tasks.failBySweep({
        taskId: task.id,
        reason: 'bench_lost',
        state: 'failed',
        leaseExpiredBefore: readAt,
        now: TaskFixtures.after(122),
      });

      expect(spared).toBeNull();
      expect(
        await world().tasks.find({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
        }),
      ).toMatchObject({
        state: 'running',
        leaseExpiresAt: TaskFixtures.after(241),
      });
      const failed = await world().tasks.failBySweep({
        taskId: task.id,
        reason: 'bench_lost',
        state: 'failed',
        leaseExpiredBefore: TaskFixtures.after(242),
        now: TaskFixtures.after(242),
      });
      expect(failed).toMatchObject({ state: 'failed' });
    });
  }

  private static findsQueuedWithBench(world: () => TaskWorld): void {
    it('returns queued tasks that have a bench, oldest first', async () => {
      const later = await TaskQueueing.queue(world(), {
        queuedAt: TaskFixtures.after(20),
      });
      const earlier = await TaskQueueing.queue(world(), {
        queuedAt: TaskFixtures.after(10),
      });
      await TaskQueueing.claimed(world(), { now: TaskFixtures.after(30) });
      await TaskQueueing.queue(world(), { benchId: taskIds.spareBench });
      await world().removeBench(taskIds.spareBench);

      const queued = await world().tasks.queuedWithBench();

      expect(queued.map((task) => task.id)).toEqual([earlier.id, later.id]);
    });
  }

  private static sparesClaimedTasksWhenOnlyQueuedMayFail(
    world: () => TaskWorld,
  ): void {
    it('leaves a claimed task running when the sweep may only end queued ones', async () => {
      const task = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });

      const spared = await world().tasks.failBySweep({
        taskId: task.id,
        reason: 'bench_removed',
        state: 'failed',
        onlyIfState: 'queued',
        now: TaskFixtures.after(5),
      });

      expect(spared).toBeNull();
      expect(
        await world().tasks.find({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
        }),
      ).toMatchObject({
        state: 'running',
      });
    });
  }
}
