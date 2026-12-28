import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';
import type { RequestScopedTable } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';

export const taskFixtures = {
  task: {
    table: taskTable,
    row: ({ workspaceId, userId, threadId }) => ({
      workspaceId,
      threadId,
      origin: 'new',
      ownerUserId: userId,
      benchName: 'Desk bench',
      kind: 'research',
      question: `question of ${workspaceId}`,
    }),
    change: { question: 'rewritten' },
  },
} satisfies Partial<Record<RequestScopedTable, RequestScopedFixture>>;
