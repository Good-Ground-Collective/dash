import { artifactRenderTable } from '#src/artifacts/repositories/artifact-renders/artifact-renders-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const artifactRenderFixture: RequestScopedFixture = {
  ownedBy: 'version',
  seed: (executor, rows) =>
    executor
      .insert(artifactRenderTable)
      .values({ versionId: rows.artifact, variantKey: 'main', width: 'wide' }),
};
