import { and, asc, count, eq, ne, notExists, sql } from 'drizzle-orm';

import type { TrackerMappingSummary } from '#src/objectives/contracts/tracker-mappings/tracker-mappings.ts';
import {
  trackerMappingSeenValueTable,
  trackerMappingStageValueTable,
  trackerMappingTable,
} from '#src/objectives/repositories/tracker-mappings/tracker-mappings-table.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

/** Each of a workspace's mappings with how many of its seen values no stage row holds. */
export class TrackerMappingSummaries {
  static of(
    executor: Transaction,
    workspaceId: string,
  ): Promise<TrackerMappingSummary[]> {
    const seen = trackerMappingSeenValueTable;
    const placed = trackerMappingStageValueTable;
    const isPlaced = executor
      .select({ placed: sql`1` })
      .from(placed)
      .where(
        and(
          eq(placed.mappingId, seen.mappingId),
          sql`${placed.source} = ${seen.kind}`,
          eq(placed.value, seen.value),
        ),
      );

    return executor
      .select({
        id: trackerMappingTable.id,
        provider: trackerMappingTable.provider,
        scopeKey: trackerMappingTable.scopeKey,
        scopeName: trackerMappingTable.scopeName,
        unmappedCount: count(seen.value),
      })
      .from(trackerMappingTable)
      .leftJoin(
        seen,
        and(
          eq(seen.mappingId, trackerMappingTable.id),
          ne(seen.kind, 'priority'),
          notExists(isPlaced),
        ),
      )
      .where(eq(trackerMappingTable.workspaceId, workspaceId))
      .groupBy(trackerMappingTable.id)
      .orderBy(asc(trackerMappingTable.scopeKey));
  }
}
