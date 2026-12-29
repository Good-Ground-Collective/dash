import { randomUUID } from 'node:crypto';

import { reviewPickSpendTable } from '#src/review-picks/repositories/review-pick-spend/review-pick-spend-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const reviewPickSpendFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(reviewPickSpendTable).values({
      workspaceId: rows.workspace,
      pullRequestNodeId: randomUUID(),
      headSha: 'abc123',
      spentAt: new Date('2026-11-26T12:00:00Z'),
    }),
};
