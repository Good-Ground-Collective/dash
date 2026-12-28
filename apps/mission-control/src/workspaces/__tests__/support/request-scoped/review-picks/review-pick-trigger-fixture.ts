import { randomUUID } from 'node:crypto';

import { reviewPickTriggerTable } from '#src/review-picks/repositories/review-pick-triggers/review-pick-triggers-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const reviewPickTriggerFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(reviewPickTriggerTable).values({
      userId: rows.bench,
      workspaceId: rows.workspace,
      pullRequestNodeId: randomUUID(),
    }),
};
