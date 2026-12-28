import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const taskFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(taskTable).values({
      workspaceId: rows.workspace,
      threadId: rows.task,
      origin: 'follow_up',
      ownerUserId: rows.bench,
      benchName: 'bench',
      kind: 'research',
      question: 'And then?',
    }),
};
