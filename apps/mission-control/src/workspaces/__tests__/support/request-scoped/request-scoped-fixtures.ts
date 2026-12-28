import type { requestScopedTables } from '#src/workspaces/definitions/table-scopes/request-scoped-tables.ts';
import { artifactRequestScopedFixtures } from '#src/workspaces/__tests__/support/request-scoped/artifact-request-scoped-fixtures.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';
import { taskRequestScopedFixtures } from '#src/workspaces/__tests__/support/request-scoped/task-request-scoped-fixtures.ts';

/** A fixture for every table on `requestScopedTables`, each module's from a file of its own. */
export const requestScopedFixtures = {
  ...taskRequestScopedFixtures,
  ...artifactRequestScopedFixtures,
} satisfies Record<(typeof requestScopedTables)[number], RequestScopedFixture>;
