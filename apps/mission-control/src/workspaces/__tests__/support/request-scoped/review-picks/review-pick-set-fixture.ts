import { randomUUID } from 'node:crypto';

import { reviewPickSetTable } from '#src/review-picks/repositories/review-pick-sets/review-pick-sets-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const reviewPickSetFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(reviewPickSetTable).values({
      workspaceId: rows.workspace,
      pullRequestNodeId: randomUUID(),
      headSha: 'abc123',
      status: 'empty',
      picks: [],
      truncated: false,
      pickedAt: new Date('2026-11-26T12:00:00Z'),
    }),
};
