import { connectionRepositoryTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const connectionRepositoryFixture: RequestScopedFixture = {
  ownedBy: 'connection',
  seed: (executor, rows) =>
    executor.insert(connectionRepositoryTable).values({
      connectionId: rows.connection,
      externalId: '1',
      fullName: 'team/app',
      url: 'https://example.com/team/app',
      defaultBranch: 'main',
      archived: false,
    }),
};
