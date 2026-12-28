import { randomUUID } from 'node:crypto';

import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const artifactFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(artifactTable).values({
      id: randomUUID(),
      serviceProfileId: rows.bench,
      workspaceId: rows.workspace,
      sessionId: 'session',
      title: 'Another page',
      kind: 'html',
      latestVersion: 1,
    }),
};
