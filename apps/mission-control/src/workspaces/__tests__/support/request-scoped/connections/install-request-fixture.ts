import { installRequestTable } from '#src/connections/repositories/install-requests/install-requests-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const installRequestFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(installRequestTable).values({
      workspaceId: rows.workspace,
      userId: rows.bench,
      provider: 'github',
      accountExternalId: '1',
      requestedAt: new Date(),
    }),
};
