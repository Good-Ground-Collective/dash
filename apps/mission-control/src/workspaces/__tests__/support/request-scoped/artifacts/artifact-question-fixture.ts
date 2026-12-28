import { artifactQuestionTable } from '#src/artifacts/repositories/artifact-question-links/artifact-questions-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const artifactQuestionFixture: RequestScopedFixture = {
  ownedBy: 'artifact',
  seed: (executor, rows) =>
    executor
      .insert(artifactQuestionTable)
      .values({ artifactId: rows.artifact, questionId: rows.question }),
};
