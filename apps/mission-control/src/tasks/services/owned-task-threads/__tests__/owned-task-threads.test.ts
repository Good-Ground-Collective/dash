import { describe, expect, it } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { ThreadNotFoundError } from '#src/tasks/errors.ts';
import { RepositoryOwnedTaskThreads } from '#src/tasks/services/owned-task-threads/owned-task-threads.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const asAda = {
  ownerUserId: taskIds.ada,
  workspaceId: foundingWorkspaceId,
};

describe('RepositoryOwnedTaskThreads', () => {
  const start = () => {
    const world = new TaskServicesWorld();
    const { threads, tasks } = world.world;
    return { world, reads: new RepositoryOwnedTaskThreads({ threads, tasks }) };
  };

  it('lists a thread with its latest task, and reads its tasks oldest first', async () => {
    const { world, reads } = start();
    const first = await world.asked({ question: 'First?' });
    const second = await world.asked({
      question: 'Second?',
      threadId: first.threadId,
    });

    const listed = await reads.list(asAda);
    const detail = await reads.detail({ ...asAda, threadId: first.threadId });

    expect(listed.map((entry) => entry.latestTask?.id)).toEqual([second.id]);
    expect(detail.tasks.map((task) => task.id)).toEqual([first.id, second.id]);
  });

  it('lists the latest task of each thread, and null for a thread with no tasks', async () => {
    const { world, reads } = start();
    const older = await world.asked({ question: 'Older?' });
    const olderLatest = await world.asked({
      question: 'Older again?',
      threadId: older.threadId,
    });
    const newer = await world.asked({ question: 'Newer?' });
    const empty = await world.world.threads.insert({
      thread: TaskFixtures.thread(),
      now: TaskFixtures.after(0),
    });

    const listed = await reads.list(asAda);
    const latestByThread = new Map(
      listed.map((entry) => [entry.thread.id, entry.latestTask?.id ?? null]),
    );

    expect(latestByThread.get(older.threadId)).toBe(olderLatest.id);
    expect(latestByThread.get(newer.threadId)).toBe(newer.id);
    expect(latestByThread.get(empty.id)).toBeNull();
  });

  it("rejects another person's thread as not found and lists none of it", async () => {
    const { world, reads } = start();
    const task = await world.asked();
    const asGrace = { ...asAda, ownerUserId: taskIds.grace };

    await expect(
      reads.detail({ ...asGrace, threadId: task.threadId }),
    ).rejects.toBeInstanceOf(ThreadNotFoundError);
    await expect(reads.list(asGrace)).resolves.toEqual([]);
  });

  it('keeps one’s own thread of another workspace out of the list and unfound', async () => {
    const { world, reads } = start();
    const task = await world.asked();
    const elsewhere = { ...asAda, workspaceId: taskIds.otherWorkspace };

    await expect(
      reads.detail({ ...elsewhere, threadId: task.threadId }),
    ).rejects.toBeInstanceOf(ThreadNotFoundError);
    await expect(reads.list(elsewhere)).resolves.toEqual([]);
  });
});
