import { describe, expect, it } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { ThreadNotFoundError } from '#src/tasks/errors.ts';
import { RepositoryOwnedTaskThreads } from '#src/tasks/services/owned-task-threads/owned-task-threads.ts';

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

    const listed = await reads.list({ ownerUserId: taskIds.ada });
    const detail = await reads.detail({
      ownerUserId: taskIds.ada,
      threadId: first.threadId,
    });

    expect(listed.map((entry) => entry.latestTask?.id)).toEqual([second.id]);
    expect(detail.tasks.map((task) => task.id)).toEqual([first.id, second.id]);
  });

  it("rejects another person's thread as not found and lists none of it", async () => {
    const { world, reads } = start();
    const task = await world.asked();

    await expect(
      reads.detail({ ownerUserId: taskIds.grace, threadId: task.threadId }),
    ).rejects.toBeInstanceOf(ThreadNotFoundError);
    await expect(reads.list({ ownerUserId: taskIds.grace })).resolves.toEqual(
      [],
    );
  });
});
