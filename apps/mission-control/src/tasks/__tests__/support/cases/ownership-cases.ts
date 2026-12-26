import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';

/** A task, its thread and its bench all belong to one workspace. */
export class OwnershipCases {
  static define(world: () => TaskWorld): void {
    OwnershipCases.refusesAnotherWorkspacesBenchAndThread(world);
    OwnershipCases.allowsOwnBenchAndNoBench(world);
  }

  private static refusesAnotherWorkspacesBenchAndThread(
    world: () => TaskWorld,
  ): void {
    it("refuses a task on another workspace's bench or thread, and stores nothing", async () => {
      const ownThread = await world().threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(0),
      });
      const otherThread = await world().threads.insert({
        thread: TaskFixtures.thread({ workspaceId: taskIds.otherWorkspace }),
        now: TaskFixtures.after(0),
      });
      await world().moveBench({
        benchId: taskIds.graceBench,
        workspaceId: taskIds.otherWorkspace,
      });

      await expect(
        world().tasks.insert(
          TaskFixtures.task(ownThread.id, { benchId: taskIds.graceBench }),
        ),
      ).rejects.toThrow(TaskOwnershipError);
      await expect(
        world().tasks.insert(TaskFixtures.task(otherThread.id)),
      ).rejects.toThrow(TaskOwnershipError);

      expect(await world().tasks.offers(taskIds.graceBench, 10)).toEqual([]);
      expect(await world().tasks.listForThread(ownThread.id)).toEqual([]);
      expect(await world().tasks.listForThread(otherThread.id)).toEqual([]);
    });
  }

  private static allowsOwnBenchAndNoBench(world: () => TaskWorld): void {
    it("accepts its workspace's bench and thread, and a task with no bench", async () => {
      const thread = await world().threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(0),
      });

      const own = await world().tasks.insert(TaskFixtures.task(thread.id));
      const benchless = await world().tasks.insert(
        TaskFixtures.task(thread.id, { benchId: null }),
      );

      expect(own.benchId).toBe(taskIds.deskBench);
      expect(benchless.benchId).toBeNull();
    });
  }
}
