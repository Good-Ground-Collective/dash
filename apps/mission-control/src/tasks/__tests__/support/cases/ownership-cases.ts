import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** A task, its thread and its bench all belong to one workspace. */
export class OwnershipCases {
  static define(world: () => TaskWorld): void {
    OwnershipCases.refusesAnotherWorkspacesBenchAndThread(world);
    OwnershipCases.allowsOwnBenchAndNoBench(world);
    OwnershipCases.changesTheThreadOnlyWithItsTask(world);
  }

  private static changesTheThreadOnlyWithItsTask(world: () => TaskWorld): void {
    const founding = { workspaceId: foundingWorkspaceId };

    it('reopens an answered thread only when the task is stored', async () => {
      const { id } = await world().threads.insert({
        thread: TaskFixtures.thread(),
        now: TaskFixtures.after(0),
      });
      const thread = { ...founding, threadId: id };
      const answered = await world().threads.setStatus({
        ...thread,
        status: 'answered',
        now: TaskFixtures.after(1),
      });
      await world().moveBench({
        benchId: taskIds.graceBench,
        workspaceId: taskIds.otherWorkspace,
      });
      const queuedAt = TaskFixtures.after(2);

      await expect(
        world().tasks.insert(
          TaskFixtures.task(id, { benchId: taskIds.graceBench, queuedAt }),
        ),
      ).rejects.toThrow(TaskOwnershipError);
      await expect(world().threads.find(thread)).resolves.toEqual(answered);

      await world().tasks.insert(TaskFixtures.task(id, { queuedAt }));
      await expect(world().threads.find(thread)).resolves.toMatchObject({
        status: 'open',
        updatedAt: queuedAt,
        answeredAt: null,
      });
    });

    it('starts no thread for a task it refuses', async () => {
      await world().moveBench({
        benchId: taskIds.graceBench,
        workspaceId: taskIds.otherWorkspace,
      });
      const { workspaceId, ...thread } = TaskFixtures.thread();
      const { threadId, ...task } = TaskFixtures.task('unused', {
        benchId: taskIds.graceBench,
      });

      await expect(
        world().tasks.insertInNewThread({ thread, task }),
      ).rejects.toThrow(TaskOwnershipError);

      await expect(world().threads.list(founding)).resolves.toEqual([]);
    });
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

      expect(
        await world().tasks.offers(
          { workspaceId: taskIds.otherWorkspace, benchId: taskIds.graceBench },
          10,
        ),
      ).toEqual([]);
      expect(
        await world().tasks.listForThread({
          workspaceId: foundingWorkspaceId,
          threadId: ownThread.id,
        }),
      ).toEqual([]);
      expect(
        await world().tasks.listForThread({
          workspaceId: taskIds.otherWorkspace,
          threadId: otherThread.id,
        }),
      ).toEqual([]);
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
