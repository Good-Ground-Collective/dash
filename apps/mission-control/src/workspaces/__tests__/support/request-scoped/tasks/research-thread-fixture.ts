import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const researchThreadFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(researchThreadTable).values({
      workspaceId: rows.workspace,
      ownerUserId: rows.bench,
      title: 'Another thread',
    }),
};
