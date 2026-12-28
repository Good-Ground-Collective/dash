import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const artifactVersionFixture: RequestScopedFixture = {
  ownedBy: 'artifact',
  seed: (executor, rows) =>
    executor.insert(artifactVersionTable).values({
      id: rows.artifact,
      artifactId: rows.artifact,
      version: 1,
      title: 'A page',
      kind: 'html',
      widths: ['wide'],
      variants: [],
    }),
};
