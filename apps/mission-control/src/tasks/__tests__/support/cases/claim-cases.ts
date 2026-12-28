import { expect, it } from 'vitest';

import {
  taskEpoch,
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Offering queued tasks to a bench and letting it claim them. */
export class ClaimCases {
  static define(world: () => TaskWorld): void {
    ClaimCases.offersOldestFirst(world);
    ClaimCases.claimsForOwnBench(world);
    ClaimCases.refusesAnotherBench(world);
    ClaimCases.refusesWhenBenchIsFull(world);
    ClaimCases.countsTasksWaitingOnYou(world);
    ClaimCases.refusesAClaimedTask(world);
  }

  private static offersOldestFirst(world: () => TaskWorld): void {
    it("offers the bench's queued tasks, oldest first, up to the limit", async () => {
      const newer = await TaskQueueing.queue(world(), {
        queuedAt: TaskFixtures.after(60),
      });
      const older = await TaskQueueing.queue(world(), {
        queuedAt: TaskFixtures.after(10),
      });
      await TaskQueueing.queue(world(), {
        benchId: taskIds.spareBench,
        queuedAt: TaskFixtures.after(0),
      });

      const offers = await world().tasks.offers(
        { workspaceId: foundingWorkspaceId, benchId: taskIds.deskBench },
        10,
      );
      expect(offers.map((task) => task.id)).toEqual([older.id, newer.id]);

      const limited = await world().tasks.offers(
        { workspaceId: foundingWorkspaceId, benchId: taskIds.deskBench },
        1,
      );
      expect(limited.map((task) => task.id)).toEqual([older.id]);
    });
  }

  private static claimsForOwnBench(world: () => TaskWorld): void {
    it('claims a queued task with a new claim id and a lease of two minutes', async () => {
      const queued = await TaskQueueing.queue(world());

      const result = await world().tasks.claim({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: queued.id,
        now: TaskFixtures.after(5),
      });

      expect(result.kind).toBe('claimed');
      if (result.kind !== 'claimed') {
        return;
      }
      expect(result.task).toMatchObject({
        state: 'running',
        claimedAt: TaskFixtures.after(5),
        startedAt: TaskFixtures.after(5),
        leaseExpiresAt: TaskFixtures.after(125),
      });
      expect(result.task.claimId).toMatch(/^[0-9a-f-]{36}$/);
      expect(
        await world().tasks.offers(
          { workspaceId: foundingWorkspaceId, benchId: taskIds.deskBench },
          10,
        ),
      ).toEqual([]);
    });
  }

  private static refusesAnotherBench(world: () => TaskWorld): void {
    it('refuses a task that is queued for another bench', async () => {
      const queued = await TaskQueueing.queue(world());

      const result = await world().tasks.claim({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.spareBench,
        taskId: queued.id,
        now: taskEpoch,
      });

      expect(result).toEqual({ kind: 'unavailable' });
      const unchanged = await world().tasks.find({
        workspaceId: foundingWorkspaceId,
        taskId: queued.id,
      });
      expect(unchanged?.state).toBe('queued');
    });
  }

  private static refusesWhenBenchIsFull(world: () => TaskWorld): void {
    it('refuses a third task while the bench holds two', async () => {
      await TaskQueueing.claimed(world(), { now: TaskFixtures.after(1) });
      await TaskQueueing.claimed(world(), { now: TaskFixtures.after(2) });
      const third = await TaskQueueing.queue(world());

      const result = await world().tasks.claim({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: third.id,
        now: TaskFixtures.after(3),
      });

      expect(result).toEqual({ kind: 'bench_full' });
      expect(
        await world().tasks.held({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
        }),
      ).toHaveLength(2);
    });
  }

  private static countsTasksWaitingOnYou(world: () => TaskWorld): void {
    it('still counts a task waiting on a prompt, and frees the slot when it ends', async () => {
      const first = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(1),
      });
      await TaskQueueing.claimed(world(), { now: TaskFixtures.after(2) });
      await world().tasks.applyUpdate({
        workspaceId: foundingWorkspaceId,
        taskId: first.id,
        claimId: TaskQueueing.claimIdOf(first),
        state: 'waiting_on_you',
        questionId: 'question-1',
        now: TaskFixtures.after(3),
      });
      const third = await TaskQueueing.queue(world());

      const refused = await world().tasks.claim({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: third.id,
        now: TaskFixtures.after(4),
      });
      expect(refused.kind).toBe('bench_full');

      await world().tasks.finish({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: first.id,
        claimId: TaskQueueing.claimIdOf(first),
        outcome: 'done',
        now: TaskFixtures.after(5),
      });
      const accepted = await world().tasks.claim({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: third.id,
        now: TaskFixtures.after(6),
      });
      expect(accepted.kind).toBe('claimed');
    });
  }

  private static refusesAClaimedTask(world: () => TaskWorld): void {
    it('refuses a task another claim already took', async () => {
      const claimed = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(1),
      });

      const result = await world().tasks.claim({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: claimed.id,
        now: TaskFixtures.after(2),
      });

      expect(result).toEqual({ kind: 'unavailable' });
    });
  }
}
