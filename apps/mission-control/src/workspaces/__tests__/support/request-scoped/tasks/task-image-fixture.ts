import { taskImageTable } from '#src/tasks/repositories/task-images/task-images-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const taskImageFixture: RequestScopedFixture = {
  ownedBy: 'task',
  seed: (executor, rows) =>
    executor.insert(taskImageTable).values({
      ownerUserId: rows.bench,
      taskId: rows.task,
      sha256: 'a'.repeat(64),
      mediaType: 'image/png',
      bytes: 1,
      objectKey: rows.task,
    }),
};
