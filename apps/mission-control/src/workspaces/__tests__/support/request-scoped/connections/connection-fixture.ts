import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const connectionFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(connectionTable).values({
      workspaceId: rows.workspace,
      provider: 'github',
      kind: 'guest',
      accountExternalId: 'another',
      accountLogin: 'another',
      accountKind: 'organization',
      accountUrl: 'https://example.com',
    }),
};
