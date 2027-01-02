import { taskSessionOptionsTable } from '#src/tasks/repositories/task-session-options/task-session-options-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const taskSessionOptionsFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(taskSessionOptionsTable).values({
      taskId: rows.task,
      workspaceId: rows.workspace,
      models: [],
      commands: [],
      reportedAt: new Date(),
    }),
};
