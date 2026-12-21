import { expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

/** Tasks: listing a thread's tasks, who can see them, and what happens to them with their bench or owner. */
export class TaskCases {
  static define(world: () => TaskWorld): void {
    TaskCases.listsTasksAndLatestDone(world);
    TaskCases.keepsTasksApart(world);
    TaskCases.keepsTasksWhenBenchIsRemoved(world);
    TaskCases.deletesTasksWithTheirOwner(world);
  }

  private static listsTasksAndLatestDone(world: () => TaskWorld): void {
    it("lists a thread's tasks oldest first and finds the latest one that is done", async () => {
      const thread = await world().threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(0),
      });
      const first = await world().tasks.insert(
        TaskFixtures.task(thread.id, { queuedAt: TaskFixtures.after(0) }),
      );
      const second = await world().tasks.insert(
        TaskFixtures.task(thread.id, {
          origin: 'follow_up',
          parentTaskId: first.id,
          queuedAt: TaskFixtures.after(100),
        }),
      );
      expect(await world().tasks.latestDone(thread.id)).toBeNull();

      for (const [task, endsAt] of [
        [first, 50],
        [second, 150],
      ] as const) {
        const claimed = await world().tasks.claim({
          benchId: taskIds.deskBench,
          taskId: task.id,
          now: TaskFixtures.after(endsAt - 10),
        });
        expect(claimed.kind).toBe('claimed');
        await world().tasks.finish({
          benchId: taskIds.deskBench,
          taskId: task.id,
          claimId:
            claimed.kind === 'claimed'
              ? TaskQueueing.claimIdOf(claimed.task)
              : '',
          outcome: 'done',
          answer: `Answer ${endsAt}`,
          now: TaskFixtures.after(endsAt),
        });
      }

      const tasks = await world().tasks.listForThread(thread.id);
      expect(tasks.map((task) => task.id)).toEqual([first.id, second.id]);
      expect((await world().tasks.latestDone(thread.id))?.id).toBe(second.id);
    });
  }

  private static keepsTasksApart(world: () => TaskWorld): void {
    it("does not show one person's task to another", async () => {
      const task = await TaskQueueing.queue(world());

      expect(await world().tasks.find(taskIds.grace, task.id)).toBeNull();
      expect(await world().tasks.find(taskIds.ada, task.id)).not.toBeNull();
    });
  }

  private static keepsTasksWhenBenchIsRemoved(world: () => TaskWorld): void {
    it("keeps a removed bench's tasks, with no bench", async () => {
      const task = await TaskQueueing.queue(world());

      await world().removeBench(taskIds.deskBench);

      const kept = await world().tasks.find(taskIds.ada, task.id);
      expect(kept).toMatchObject({ benchId: null, benchName: 'desk-bench' });
    });
  }

  private static deletesTasksWithTheirOwner(world: () => TaskWorld): void {
    it("deletes a person's tasks with them, and no one else's", async () => {
      const mine = await TaskQueueing.queue(world());
      const theirs = await TaskQueueing.queue(world(), {
        ownerUserId: taskIds.grace,
        benchId: taskIds.graceBench,
        benchName: 'grace-bench',
      });

      await world().removeUser(taskIds.ada);

      expect(await world().tasks.find(taskIds.ada, mine.id)).toBeNull();
      expect(await world().tasks.find(taskIds.grace, theirs.id)).not.toBeNull();
    });
  }
}
