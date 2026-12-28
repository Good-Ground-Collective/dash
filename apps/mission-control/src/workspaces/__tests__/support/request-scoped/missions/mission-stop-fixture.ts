import { sql } from 'drizzle-orm';

import { missionStopTable } from '#src/missions/repositories/mission-stops/mission-stops-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const missionStopFixture: RequestScopedFixture = {
  ownedBy: 'bench',
  ownerColumn: 'reported_by',
  seed: (executor, rows) =>
    executor.insert(missionStopTable).values({
      id: rows.task,
      sessionId: 'session',
      reportedBy: rows.bench,
      requestedByUserId: rows.bench,
      scopeKind: 'epic',
      scopeId: 'E',
      message: sql`'{}'`,
      requestedAt: new Date('2026-11-26T12:00:00Z'),
    }),
};
