import { artifactObjectTable } from '#src/artifacts/repositories/artifact-objects/artifact-objects-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const artifactObjectFixture: RequestScopedFixture = {
  ownedBy: 'bench',
  seed: (executor, rows) =>
    executor.insert(artifactObjectTable).values({
      serviceProfileId: rows.bench,
      sha256: 'a'.repeat(64),
      bytes: 1,
      mediaType: 'text/html',
      objectKey: `${rows.bench}/content`,
    }),
};
