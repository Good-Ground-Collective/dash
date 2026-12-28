import { taskChatMessageTable } from '#src/tasks/repositories/task-chat-messages/task-chat-messages-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const taskChatMessageFixture: RequestScopedFixture = {
  ownedBy: 'task',
  seed: (executor, rows) =>
    executor
      .insert(taskChatMessageTable)
      .values({ taskId: rows.task, seq: 1, text: 'hello' }),
};
