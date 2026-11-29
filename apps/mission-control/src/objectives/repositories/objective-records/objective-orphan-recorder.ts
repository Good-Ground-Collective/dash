import { and, eq, inArray, lt, ne, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type {
  OrphanedOverlay,
  RestoredOverlay,
} from '#src/objectives/contracts/objective-orphans.ts';
import {
  objectiveOverlayOrphanTable,
  objectiveOverlayTable,
} from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import {
  objectiveEpicTable,
  objectiveInitiativeTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type { Transaction } from '#src/platform/services/replaced-rows/replaced-rows.ts';

/** The orphan bookkeeping of a replace: runs inside its transaction, around the prune. */
export class ObjectiveOrphanRecorder {
  /**
   * Records an orphan, with its last title and link, for each overlay on an initiative or epic
   * this read prunes, unless another connection still holds that node.
   */
  static async record(props: {
    transaction: Transaction;
    connectionId: string;
    syncedAt: Date;
  }): Promise<OrphanedOverlay[]> {
    const orphaned: OrphanedOverlay[] = [];
    const levels = [
      { kind: 'initiative', table: objectiveInitiativeTable },
      { kind: 'epic', table: objectiveEpicTable },
    ] as const;
    for (const { kind, table } of levels) {
      const pruned = await ObjectiveOrphanRecorder.prunedOverlays({
        ...props,
        table,
      });
      if (pruned.length === 0) {
        continue;
      }

      const inserted = await props.transaction
        .insert(objectiveOverlayOrphanTable)
        .values(pruned.map((row) => ({ ...row, kind })))
        .onConflictDoNothing()
        .returning({
          userId: objectiveOverlayOrphanTable.userId,
          nodeId: objectiveOverlayOrphanTable.nodeId,
          title: objectiveOverlayOrphanTable.title,
        });
      orphaned.push(...inserted);
    }
    return orphaned;
  }

  /** Deletes the orphans of nodes this connection reports again. */
  static async clearRestored(props: {
    transaction: Transaction;
    connectionId: string;
    syncedAt: Date;
  }): Promise<RestoredOverlay[]> {
    const { transaction, connectionId, syncedAt } = props;
    const reported = (
      table: typeof objectiveInitiativeTable | typeof objectiveEpicTable,
    ) =>
      transaction
        .select({ nodeId: table.nodeId })
        .from(table)
        .where(
          and(
            eq(table.connectionId, connectionId),
            eq(table.syncedAt, syncedAt),
          ),
        );
    return transaction
      .delete(objectiveOverlayOrphanTable)
      .where(
        inArray(
          objectiveOverlayOrphanTable.nodeId,
          reported(objectiveInitiativeTable).union(
            reported(objectiveEpicTable),
          ),
        ),
      )
      .returning({
        userId: objectiveOverlayOrphanTable.userId,
        nodeId: objectiveOverlayOrphanTable.nodeId,
      });
  }

  /** The overlaid nodes of `table` this read prunes that no other connection holds. */
  private static async prunedOverlays(props: {
    transaction: Transaction;
    connectionId: string;
    syncedAt: Date;
    table: typeof objectiveInitiativeTable | typeof objectiveEpicTable;
  }) {
    const { transaction, connectionId, syncedAt, table } = props;
    const heldElsewhere = [
      alias(objectiveInitiativeTable, 'held_initiative'),
      alias(objectiveEpicTable, 'held_epic'),
      alias(objectiveTicketTable, 'held_ticket'),
    ].map((held) =>
      notExists(
        transaction
          .select({ one: sql`1` })
          .from(held)
          .where(
            and(
              eq(held.nodeId, table.nodeId),
              ne(held.connectionId, connectionId),
            ),
          ),
      ),
    );
    return transaction
      .select({
        userId: objectiveOverlayTable.userId,
        nodeId: table.nodeId,
        title: table.title,
        url: table.url,
      })
      .from(table)
      .innerJoin(
        objectiveOverlayTable,
        eq(objectiveOverlayTable.nodeId, table.nodeId),
      )
      .where(
        and(
          eq(table.connectionId, connectionId),
          lt(table.syncedAt, syncedAt),
          ...heldElsewhere,
        ),
      );
  }
}
