import { asc, sql } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { objectiveSyncTable } from '#src/objectives/repositories/objective-records/objective-records-table.ts';

/**
 * The order of connections holding the same objective, for every read that joins
 * `objective_sync`. The first wins, except where `DistinctObjectives` picks an initiative's copy
 * by the epics it holds. The order is a connection whose last read worked before one whose read failed, so a dead
 * credential's stale copy never hides a fresh one, then by account.
 */
export const connectionPrecedence = [
  asc(sql`${objectiveSyncTable.lastError} is not null`),
  asc(connectionTable.accountLogin),
  asc(connectionTable.createdAt),
  asc(connectionTable.id),
];
