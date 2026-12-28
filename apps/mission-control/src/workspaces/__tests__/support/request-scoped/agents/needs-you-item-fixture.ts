import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const needsYouItemFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(needsYouItemTable).values({
      workspaceId: rows.workspace,
      reportedBy: rows.bench,
      sessionId: 'request-scoped',
    }),
};
