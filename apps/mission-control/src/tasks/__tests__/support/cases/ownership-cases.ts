import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';

/** A task, its thread and its bench all belong to one person. */
export class OwnershipCases {
  static define(world: () => TaskWorld): void {
    OwnershipCases.refusesAnotherPersonsBenchAndThread(world);
    OwnershipCases.allowsOwnBenchAndNoBench(world);
  }

  private static refusesAnotherPersonsBenchAndThread(
    world: () => TaskWorld,
  ): void {
    it("refuses a task on another person's bench or thread, and a default bench that is not the person's, and stores nothing", async () => {
      const adaThread = await world().threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(0),
      });
      const graceThread = await world().threads.insert({
        thread: TaskFixtures.thread({ ownerUserId: taskIds.grace }),
        now: TaskFixtures.after(0),
      });

      await expect(
        world().tasks.insert(
          TaskFixtures.task(adaThread.id, { benchId: taskIds.graceBench }),
        ),
      ).rejects.toThrow(TaskOwnershipError);
      await expect(
        world().tasks.insert(TaskFixtures.task(graceThread.id)),
      ).rejects.toThrow(TaskOwnershipError);
      await expect(
        world().settings.put(taskIds.ada, taskIds.graceBench),
      ).rejects.toThrow(TaskOwnershipError);

      expect(await world().tasks.offers(taskIds.graceBench, 10)).toEqual([]);
      expect(await world().tasks.listForThread(adaThread.id)).toEqual([]);
      expect(await world().tasks.listForThread(graceThread.id)).toEqual([]);
      expect(await world().settings.get(taskIds.ada)).toBeNull();
    });
  }

  private static allowsOwnBenchAndNoBench(world: () => TaskWorld): void {
    it("accepts a person's own bench and thread, and a task or default with no bench", async () => {
      const thread = await world().threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(0),
      });

      const own = await world().tasks.insert(TaskFixtures.task(thread.id));
      const benchless = await world().tasks.insert(
        TaskFixtures.task(thread.id, { benchId: null }),
      );
      await world().settings.put(taskIds.ada, taskIds.spareBench);
      await world().settings.put(taskIds.ada, null);

      expect(own.benchId).toBe(taskIds.deskBench);
      expect(benchless.benchId).toBeNull();
      expect(await world().settings.get(taskIds.ada)).toMatchObject({
        defaultBenchId: null,
      });
    });
  }
}
