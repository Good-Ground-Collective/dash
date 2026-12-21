import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

/** What stays and what goes when a bench or a person is deleted. */
export class RetentionCases {
  static define(world: () => TaskWorld): void {
    RetentionCases.keepsRowsWhenBenchIsRemoved(world);
    RetentionCases.deletesRowsWithTheirOwner(world);
  }

  private static keepsRowsWhenBenchIsRemoved(world: () => TaskWorld): void {
    it("keeps a removed bench's tasks and the owner's settings, with no bench", async () => {
      const task = await TaskQueueing.queue(world());
      await world().settings.put(taskIds.ada, taskIds.deskBench);

      await world().removeBench(taskIds.deskBench);

      const kept = await world().tasks.find(taskIds.ada, task.id);
      expect(kept).toMatchObject({ benchId: null, benchName: 'desk-bench' });
      const settings = await world().settings.get(taskIds.ada);
      expect(settings).toMatchObject({
        ownerUserId: taskIds.ada,
        defaultBenchId: null,
      });
    });
  }

  private static deletesRowsWithTheirOwner(world: () => TaskWorld): void {
    it("deletes a person's threads, tasks and settings with them, and no one else's", async () => {
      const mine = await TaskQueueing.queue(world(), {
        queuedAt: TaskFixtures.after(0),
      });
      await world().settings.put(taskIds.ada, taskIds.deskBench);
      const thread = await world().threads.insert({
        thread: {
          ownerUserId: taskIds.grace,
          title: 'Grace asks',
          scopeKind: null,
          scopeId: null,
          ticketRef: null,
          repository: null,
        },
        now: TaskFixtures.after(0),
      });
      await world().settings.put(taskIds.grace, taskIds.graceBench);

      await world().removeUser(taskIds.ada);

      expect(await world().tasks.find(taskIds.ada, mine.id)).toBeNull();
      expect(await world().threads.list(taskIds.ada)).toEqual([]);
      expect(await world().settings.get(taskIds.ada)).toBeNull();
      expect(
        await world().threads.find(taskIds.grace, thread.id),
      ).not.toBeNull();
      expect(await world().settings.get(taskIds.grace)).not.toBeNull();
    });
  }
}
