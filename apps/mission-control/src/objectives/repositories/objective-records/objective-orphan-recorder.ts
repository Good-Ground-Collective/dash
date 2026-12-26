import { and, eq, inArray, lt, ne, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  objectiveOverlayOrphanTable,
  objectiveOverlayTable,
} from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import {
  objectiveEpicTable,
  objectiveInitiativeTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

/** The orphan bookkeeping of a replace: runs inside its transaction, around the prune. */
export class ObjectiveOrphanRecorder {
  /**
   * Records an orphan, with its last title and link, for each overlay of the connection's
   * workspace on an initiative or epic this read prunes, unless another connection of that
   * workspace still holds the node.
   */
  static async record(props: {
    transaction: Transaction;
    connectionId: string;
    syncedAt: Date;
  }): Promise<void> {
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

      await props.transaction
        .insert(objectiveOverlayOrphanTable)
        .values(pruned.map((row) => ({ ...row, kind })))
        .onConflictDoNothing();
    }
  }

  /** Deletes the orphans, in the connection's workspace, of nodes this connection reports again. */
  static async clearRestored(props: {
    transaction: Transaction;
    connectionId: string;
    syncedAt: Date;
  }): Promise<void> {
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
    const ownWorkspace = transaction
      .select({ workspaceId: connectionTable.workspaceId })
      .from(connectionTable)
      .where(eq(connectionTable.id, connectionId));
    await transaction
      .delete(objectiveOverlayOrphanTable)
      .where(
        and(
          inArray(objectiveOverlayOrphanTable.workspaceId, ownWorkspace),
          inArray(
            objectiveOverlayOrphanTable.nodeId,
            reported(objectiveInitiativeTable).union(
              reported(objectiveEpicTable),
            ),
          ),
        ),
      );
  }

  /** The nodes of `table` overlaid in the connection's workspace that this read prunes and no other connection of that workspace holds. */
  private static async prunedOverlays(props: {
    transaction: Transaction;
    connectionId: string;
    syncedAt: Date;
    table: typeof objectiveInitiativeTable | typeof objectiveEpicTable;
  }) {
    const { transaction, connectionId, syncedAt, table } = props;
    const heldConnection = alias(connectionTable, 'held_connection');
    const heldElsewhere = [
      alias(objectiveInitiativeTable, 'held_initiative'),
      alias(objectiveEpicTable, 'held_epic'),
      alias(objectiveTicketTable, 'held_ticket'),
    ].map((held) =>
      notExists(
        transaction
          .select({ one: sql`1` })
          .from(held)
          .innerJoin(heldConnection, eq(heldConnection.id, held.connectionId))
          .where(
            and(
              eq(heldConnection.workspaceId, connectionTable.workspaceId),
              eq(held.nodeId, table.nodeId),
              ne(held.connectionId, connectionId),
            ),
          ),
      ),
    );
    return transaction
      .select({
        workspaceId: objectiveOverlayTable.workspaceId,
        updatedBy: objectiveOverlayTable.updatedBy,
        nodeId: table.nodeId,
        title: table.title,
        url: table.url,
      })
      .from(table)
      .innerJoin(connectionTable, eq(connectionTable.id, table.connectionId))
      .innerJoin(
        objectiveOverlayTable,
        and(
          eq(objectiveOverlayTable.workspaceId, connectionTable.workspaceId),
          eq(objectiveOverlayTable.nodeId, table.nodeId),
        ),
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
