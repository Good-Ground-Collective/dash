import { asc, eq } from 'drizzle-orm';

import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

/** The task module's request-scoped tables. */
export const taskRequestScopedFixtures = {
  task: {
    key: (owner) => owner.row,
    async seed(executor, owner) {
      await executor.insert(researchThreadTable).values({
        id: owner.row,
        workspaceId: owner.workspaceId,
        ownerUserId: owner.bench,
        title: 'A thread',
      });
      await executor.insert(taskTable).values({
        id: owner.row,
        workspaceId: owner.workspaceId,
        threadId: owner.row,
        origin: 'new',
        ownerUserId: owner.bench,
        benchName: 'bench',
        kind: 'research',
        question: 'Why?',
      });
    },
    async seen(executor) {
      const rows = await executor
        .select({ key: taskTable.id })
        .from(taskTable)
        .orderBy(asc(taskTable.id));
      return rows.map((row) => row.key);
    },
    rewrite: (executor, key) =>
      executor
        .update(taskTable)
        .set({ question: 'rewritten' })
        .where(eq(taskTable.id, key))
        .returning(),
  },
} satisfies Record<string, RequestScopedFixture>;
