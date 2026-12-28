import { randomUUID } from 'node:crypto';

import { artifactCommentTable } from '#src/artifacts/repositories/artifact-comments/artifact-comments-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const artifactCommentFixture: RequestScopedFixture = {
  ownedBy: 'artifact',
  seed: (executor, rows) =>
    executor.insert(artifactCommentTable).values({
      id: randomUUID(),
      artifactId: rows.artifact,
      version: 1,
      authorUserId: rows.bench,
      body: 'A comment',
      number: 1,
    }),
};
