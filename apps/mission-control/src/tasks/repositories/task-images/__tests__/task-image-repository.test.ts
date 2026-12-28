import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { TaskImageCases } from '#src/tasks/__tests__/support/cases/images/task-image-cases.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';
import { taskImageTable } from '#src/tasks/repositories/task-images/task-images-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_task_images',
  cases: (world) => {
    TaskImageCases.define(world);
  },
  databaseCases: (database) => {
    it('deletes a task’s image rows with the task', async () => {
      const chat = await TaskQueueing.queue(database(), { kind: 'chat' });
      await database().images.record(
        {
          ownerUserId: taskIds.ada,
          taskId: chat.id,
          sha256: 'a'.repeat(64),
          mediaType: 'image/png',
          bytes: 3,
          objectKey: `tasks/${taskIds.ada}/${'a'.repeat(64)}`,
        },
        { workspaceId: foundingWorkspaceId },
      );

      await database()
        .database.system.delete(taskTable)
        .where(eq(taskTable.id, chat.id));

      expect(
        await database().database.system.select().from(taskImageTable),
      ).toEqual([]);
    });
  },
});
