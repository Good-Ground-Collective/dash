import { mentionSpendTable } from '#src/mentions/repositories/mention-spend/mention-spend-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const mentionSpendFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(mentionSpendTable).values({
      workspaceId: rows.workspace,
      status: 'classified',
      spentAt: new Date('2026-11-26T12:00:00Z'),
    }),
};
