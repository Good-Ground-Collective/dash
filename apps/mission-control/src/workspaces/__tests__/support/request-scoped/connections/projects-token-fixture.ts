import { connectionProjectsTokenTable } from '#src/connections/repositories/projects-tokens/projects-tokens-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const projectsTokenFixture: RequestScopedFixture = {
  ownedBy: 'connection',
  seed: (executor, rows) =>
    executor.insert(connectionProjectsTokenTable).values({
      connectionId: rows.connection,
      sealedToken: 'sealed',
      lastFour: 'abcd',
      scopes: [],
    }),
};
