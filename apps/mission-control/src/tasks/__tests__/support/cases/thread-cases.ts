import { expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

/** Threads, the tasks that answer them, and the owner's default bench. */
export class ThreadCases {
  static define(world: () => TaskWorld): void {
    ThreadCases.listsOwnThreadsNewestFirst(world);
    ThreadCases.answersAndReopens(world);
    ThreadCases.listsTasksAndLatestDone(world);
    ThreadCases.keepsOwnersApart(world);
    ThreadCases.storesDefaultBench(world);
  }

  private static listsOwnThreadsNewestFirst(world: () => TaskWorld): void {
    it("lists the owner's threads by last activity, and by status when asked", async () => {
      const first = await world().threads.insert({
        thread: TaskFixtures.thread({ title: 'First' }),
        now: TaskFixtures.after(0),
      });
      const second = await world().threads.insert({
        thread: TaskFixtures.thread({ title: 'Second' }),
        now: TaskFixtures.after(10),
      });
      await world().threads.touch({
        threadId: first.id,
        now: TaskFixtures.after(20),
      });
      await world().threads.setStatus({
        ownerUserId: taskIds.ada,
        threadId: second.id,
        status: 'answered',
        now: TaskFixtures.after(5),
      });

      const all = await world().threads.list(taskIds.ada);
      expect(all.map((thread) => thread.title)).toEqual(['First', 'Second']);
      const open = await world().threads.list(taskIds.ada, 'open');
      expect(open.map((thread) => thread.title)).toEqual(['First']);
    });
  }

  private static answersAndReopens(world: () => TaskWorld): void {
    it('marks a thread answered with the time, and reopening clears it', async () => {
      const thread = await world().threads.insert({
        thread: TaskFixtures.thread({
          scopeKind: 'epic',
          scopeId: '662',
          repository: 'example/widgets',
        }),
        now: TaskFixtures.after(0),
      });
      expect(thread).toMatchObject({
        status: 'open',
        answeredAt: null,
        scopeKind: 'epic',
        scopeId: '662',
        repository: 'example/widgets',
      });

      const answered = await world().threads.setStatus({
        ownerUserId: taskIds.ada,
        threadId: thread.id,
        status: 'answered',
        now: TaskFixtures.after(30),
      });
      expect(answered).toMatchObject({
        status: 'answered',
        answeredAt: TaskFixtures.after(30),
        updatedAt: TaskFixtures.after(30),
      });

      const reopened = await world().threads.setStatus({
        ownerUserId: taskIds.ada,
        threadId: thread.id,
        status: 'open',
        now: TaskFixtures.after(60),
      });
      expect(reopened).toMatchObject({ status: 'open', answeredAt: null });
    });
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

  private static keepsOwnersApart(world: () => TaskWorld): void {
    it("does not show one person's thread or task to another", async () => {
      const task = await TaskQueueing.queue(world());

      expect(await world().tasks.find(taskIds.grace, task.id)).toBeNull();
      expect(
        await world().threads.find(taskIds.grace, task.threadId),
      ).toBeNull();
      expect(
        await world().threads.setStatus({
          ownerUserId: taskIds.grace,
          threadId: task.threadId,
          status: 'answered',
          now: TaskFixtures.after(1),
        }),
      ).toBeNull();
    });
  }

  private static storesDefaultBench(world: () => TaskWorld): void {
    it("stores the owner's default bench, replaces it, and clears it", async () => {
      expect(await world().settings.get(taskIds.ada)).toBeNull();

      await world().settings.put(taskIds.ada, taskIds.deskBench);
      await world().settings.put(taskIds.ada, taskIds.spareBench);
      expect((await world().settings.get(taskIds.ada))?.defaultBenchId).toBe(
        taskIds.spareBench,
      );

      await world().settings.put(taskIds.ada, null);
      expect(
        (await world().settings.get(taskIds.ada))?.defaultBenchId,
      ).toBeNull();
    });
  }
}
