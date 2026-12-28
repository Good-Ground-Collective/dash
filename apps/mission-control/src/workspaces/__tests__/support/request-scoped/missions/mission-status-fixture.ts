import { sql } from 'drizzle-orm';

import { missionStatusTable } from '#src/missions/repositories/mission-statuses/mission-statuses-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const missionStatusFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(missionStatusTable).values({
      workspaceId: rows.workspace,
      reportedBy: rows.bench,
      scopeKind: 'epic',
      scopeId: 'E',
      sessionId: 'session',
      harness: 'claude',
      message: sql`'{}'`,
      emittedAt: new Date('2026-11-26T12:00:00Z'),
    }),
};
