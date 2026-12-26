import { beforeEach, describe, expect, it } from 'vitest';

import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { RepositoryStoppableTaskLookup } from '#src/tasks/services/stoppable-task-lookup/stoppable-task-lookup.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let lookup: RepositoryStoppableTaskLookup;
let task: Task;
beforeEach(async () => {
  const world = new InMemoryTaskWorld();
  lookup = new RepositoryStoppableTaskLookup({ tasks: world.tasks });
  task = await TaskQueueing.queue(world);
});

describe('RepositoryStoppableTaskLookup', () => {
  it.each([
    ['their active workspace is the task’s', foundingWorkspaceId],
    ['they are in another workspace', taskIds.otherWorkspace],
    ['they have no active workspace', null],
  ])('finds the starter’s own task when %s', async (_when, workspaceId) => {
    await expect(
      lookup.find({ userId: taskIds.ada, workspaceId, taskId: task.id }),
    ).resolves.toEqual(task);
  });

  it('finds a colleague’s task of the active workspace', async () => {
    await expect(
      lookup.find({
        userId: taskIds.grace,
        workspaceId: foundingWorkspaceId,
        taskId: task.id,
      }),
    ).resolves.toEqual(task);
  });

  it.each([
    ['is in another workspace', taskIds.otherWorkspace],
    ['has no active workspace', null],
  ])(
    'finds nothing of someone else’s for a person who %s',
    async (_who, workspaceId) => {
      await expect(
        lookup.find({ userId: taskIds.grace, workspaceId, taskId: task.id }),
      ).resolves.toBeNull();
    },
  );
});
