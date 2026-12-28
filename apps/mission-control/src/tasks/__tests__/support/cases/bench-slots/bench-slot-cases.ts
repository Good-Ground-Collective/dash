import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

const limits = {
  taskTimeLimitMinutes: 30,
  chatSilenceLimitMinutes: 60,
  chatIdleTimeoutMinutes: 15,
};

/** A bench's slots, filled by the weight of the tasks it holds. */
export class BenchSlotCases {
  static define(world: () => TaskWorld): void {
    BenchSlotCases.claimsByWeight(world);
    BenchSlotCases.refusesAnOversizedTask(world);
    BenchSlotCases.countsUsage(world);
    BenchSlotCases.keepsSlotsLeftOut(world);
  }

  private static claimsByWeight(world: () => TaskWorld): void {
    it('claims while the held weight and the candidate fit the slots, and no further', async () => {
      await BenchSlotCases.chooseSlots(world(), 5);
      await BenchSlotCases.claim(world(), 3);

      expect(await BenchSlotCases.claim(world(), 3)).toBe('bench_full');
      expect(await BenchSlotCases.claim(world(), 2)).toBe('claimed');
      expect(await BenchSlotCases.claim(world(), 1)).toBe('bench_full');
    });
  }

  private static refusesAnOversizedTask(world: () => TaskWorld): void {
    it('refuses a task heavier than the slots of an empty bench', async () => {
      expect(await BenchSlotCases.claim(world(), 3)).toBe('bench_full');
      expect(
        await world().tasks.held({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
        }),
      ).toEqual([]);
    });
  }

  private static countsUsage(world: () => TaskWorld): void {
    it('reads two slots until the owner chooses, and sums the held weights', async () => {
      expect(
        await world().benchSlots.usage({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
        }),
      ).toEqual({
        capacity: 2,
        used: 0,
      });

      await BenchSlotCases.chooseSlots(world(), 8);
      await BenchSlotCases.claim(world(), 4);
      await BenchSlotCases.claim(world(), 1);
      await TaskQueueing.queue(world());

      expect(
        await world().benchSlots.usage({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
        }),
      ).toEqual({
        capacity: 8,
        used: 5,
      });
      expect(
        await world().benchSlots.usage({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.spareBench,
        }),
      ).toEqual({
        capacity: 2,
        used: 0,
      });
    });
  }

  private static keepsSlotsLeftOut(world: () => TaskWorld): void {
    it('keeps the slots a later save leaves out, and clears them with null', async () => {
      await BenchSlotCases.chooseSlots(world(), 8);
      await world().benchSettings.put({
        updatedBy: taskIds.ada,
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        settings: limits,
      });
      const kept = await world().benchSlots.usage({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
      });
      await BenchSlotCases.chooseSlots(world(), null);
      const cleared = await world().benchSlots.usage({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
      });

      expect(kept.capacity).toBe(8);
      expect(cleared.capacity).toBe(2);
    });
  }

  private static async chooseSlots(
    world: TaskWorld,
    maxSlots: number | null,
  ): Promise<void> {
    await world.benchSettings.put({
      updatedBy: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      settings: {
        ...limits,
        maxSlots,
      },
    });
  }

  /** Queues a task of `slotWeight` on the desk bench and answers what claiming it came to. */
  private static async claim(
    world: TaskWorld,
    slotWeight: number,
  ): Promise<string> {
    const queued = await TaskQueueing.queue(world, { slotWeight });
    const result = await world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      taskId: queued.id,
      now: TaskFixtures.after(1),
    });
    return result.kind;
  }
}
