import { expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
  founding,
  foundingDesk,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Tasks: listing a thread's tasks, who can see them, and what happens to them with their bench or owner. */
export class TaskCases {
  static define(world: () => TaskWorld): void {
    TaskCases.listsTasksAndLatestDone(world);
    TaskCases.findsLatestTaskPerThread(world);
    TaskCases.findsFirstLinks(world);
    TaskCases.keepsTasksApart(world);
    TaskCases.keepsTasksWhenBenchIsRemoved(world);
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
      expect(
        await world().tasks.latestDone({ ...founding, threadId: thread.id }),
      ).toBeNull();

      for (const [task, endsAt] of [
        [first, 50],
        [second, 150],
      ] as const) {
        const claimed = await world().tasks.claim({
          ...foundingDesk,
          taskId: task.id,
          now: TaskFixtures.after(endsAt - 10),
        });
        expect(claimed.kind).toBe('claimed');
        await world().tasks.finish({
          ...foundingDesk,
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

      const tasks = await world().tasks.listForThread({
        ...founding,
        threadId: thread.id,
      });
      expect(tasks.map((task) => task.id)).toEqual([first.id, second.id]);
      expect(
        (await world().tasks.latestDone({ ...founding, threadId: thread.id }))
          ?.id,
      ).toBe(second.id);
    });
  }

  private static findsLatestTaskPerThread(world: () => TaskWorld): void {
    it('finds the latest queued task of each thread, and none for a thread with no tasks', async () => {
      const [busy, quiet, empty] = await Promise.all(
        [0, 1, 2].map((offset) =>
          world().threads.insert({
            thread: TaskFixtures.thread(),
            now: TaskFixtures.after(offset),
          }),
        ),
      );
      if (busy === undefined || quiet === undefined || empty === undefined) {
        throw new Error('threads were not stored');
      }
      await world().tasks.insert(
        TaskFixtures.task(busy.id, { queuedAt: TaskFixtures.after(0) }),
      );
      const busyLatest = await world().tasks.insert(
        TaskFixtures.task(busy.id, { queuedAt: TaskFixtures.after(100) }),
      );
      const quietOnly = await world().tasks.insert(
        TaskFixtures.task(quiet.id, { queuedAt: TaskFixtures.after(50) }),
      );

      const latest = await world().tasks.latestForThreads({
        ...founding,
        threadIds: [busy.id, quiet.id, empty.id],
      });

      expect(latest.get(busy.id)?.id).toBe(busyLatest.id);
      expect(latest.get(quiet.id)?.id).toBe(quietOnly.id);
      expect(latest.has(empty.id)).toBe(false);
      expect(
        (await world().tasks.latestForThreads({ ...founding, threadIds: [] }))
          .size,
      ).toBe(0);
    });
  }

  private static findsFirstLinks(world: () => TaskWorld): void {
    it("finds the links of a thread's oldest task, and none for a thread with no tasks", async () => {
      const thread = await world().threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(0),
      });
      const empty = await world().threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(1),
      });
      await world().tasks.insert(
        TaskFixtures.task(thread.id, {
          links: { epic: 'https://example.test/later' },
          queuedAt: TaskFixtures.after(100),
        }),
      );
      await world().tasks.insert(
        TaskFixtures.task(thread.id, {
          links: { epic: 'https://example.test/first' },
          queuedAt: TaskFixtures.after(0),
        }),
      );

      expect(
        await world().tasks.firstLinksForThread({
          ...founding,
          threadId: thread.id,
        }),
      ).toEqual({
        epic: 'https://example.test/first',
      });
      expect(
        await world().tasks.firstLinksForThread({
          ...founding,
          threadId: empty.id,
        }),
      ).toEqual({});
    });
  }

  private static keepsTasksApart(world: () => TaskWorld): void {
    it("does not show one workspace's task to another, and finds a person's own in any", async () => {
      const task = await TaskQueueing.queue(world());
      const taskId = task.id;

      expect(task.workspaceId).toBe(foundingWorkspaceId);
      expect(
        await world().tasks.find({
          workspaceId: taskIds.otherWorkspace,
          taskId,
        }),
      ).toBeNull();
      expect(await world().tasks.find({ ...founding, taskId })).toEqual(task);
      expect(
        await world().tasks.findStartedBy({ ownerUserId: taskIds.ada, taskId }),
      ).toEqual(task);
      expect(
        await world().tasks.findStartedBy({
          ownerUserId: taskIds.grace,
          taskId,
        }),
      ).toBeNull();
    });
  }

  private static keepsTasksWhenBenchIsRemoved(world: () => TaskWorld): void {
    it("keeps a removed bench's tasks, with no bench", async () => {
      const task = await TaskQueueing.queue(world());

      await world().removeBench(taskIds.deskBench);

      const kept = await world().tasks.find({ ...founding, taskId: task.id });
      expect(kept).toMatchObject({ benchId: null, benchName: 'desk-bench' });
    });
  }
}
