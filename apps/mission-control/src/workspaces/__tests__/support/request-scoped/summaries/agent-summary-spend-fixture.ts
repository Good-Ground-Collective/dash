import { agentSummarySpendTable } from '#src/summaries/repositories/summary-spend/summary-spend-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const agentSummarySpendFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(agentSummarySpendTable).values({
      workspaceId: rows.workspace,
      status: 'written',
      spentAt: new Date('2026-11-26T12:00:00Z'),
    }),
};
