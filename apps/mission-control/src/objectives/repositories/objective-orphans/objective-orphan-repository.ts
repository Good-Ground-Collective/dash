import {
  and,
  type AnyColumn,
  eq,
  isNull,
  lt,
  notExists,
  type SQL,
  sql,
} from 'drizzle-orm';

import type { OrphanedOverlay } from '#src/objectives/contracts/objective-orphans.ts';
import {
  objectiveOverlayOrphanTable,
  objectiveOverlayTable,
} from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import {
  objectiveEpicTable,
  objectiveInitiativeTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

export interface ObjectiveOrphanRepository {
  /**
   * Records an orphan, with no title or link, for every overlay whose node is in no objective
   * table and that has none yet. Answers the orphans it recorded.
   */
  recordMissingNodes(): Promise<OrphanedOverlay[]>;
  /**
   * Deletes the overlay and the orphan of every orphan recorded before `orphanedBefore` that
   * nobody kept and whose node is still in no objective table, together. Answers the people and
   * nodes it removed.
   */
  removeUnkept(props: {
    orphanedBefore: Date;
  }): Promise<{ userId: string; nodeId: string }[]>;
  /** Every orphan nobody kept, so a raise that failed can be made again. */
  unkept(): Promise<OrphanedOverlay[]>;
}

export class DrizzleObjectiveOrphanRepository implements ObjectiveOrphanRepository {
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async recordMissingNodes(): Promise<OrphanedOverlay[]> {
    const overlay = objectiveOverlayTable;
    const inNoTable = this.inNoTable(overlay.nodeId);

    const missing = await this.database.orm
      .select({ userId: overlay.userId, nodeId: overlay.nodeId })
      .from(overlay)
      .leftJoin(
        objectiveOverlayOrphanTable,
        and(
          eq(objectiveOverlayOrphanTable.userId, overlay.userId),
          eq(objectiveOverlayOrphanTable.nodeId, overlay.nodeId),
        ),
      )
      .where(and(isNull(objectiveOverlayOrphanTable.userId), ...inNoTable));
    if (missing.length === 0) {
      return [];
    }

    return this.database.orm
      .insert(objectiveOverlayOrphanTable)
      .values(missing)
      .onConflictDoNothing()
      .returning({
        userId: objectiveOverlayOrphanTable.userId,
        nodeId: objectiveOverlayOrphanTable.nodeId,
        title: objectiveOverlayOrphanTable.title,
      });
  }

  async removeUnkept(props: {
    orphanedBefore: Date;
  }): Promise<{ userId: string; nodeId: string }[]> {
    return this.database.orm.transaction(async (transaction) => {
      const removed = await transaction
        .delete(objectiveOverlayOrphanTable)
        .where(
          and(
            isNull(objectiveOverlayOrphanTable.keptAt),
            lt(objectiveOverlayOrphanTable.orphanedAt, props.orphanedBefore),
            ...this.inNoTable(objectiveOverlayOrphanTable.nodeId),
          ),
        )
        .returning({
          userId: objectiveOverlayOrphanTable.userId,
          nodeId: objectiveOverlayOrphanTable.nodeId,
        });
      for (const { userId, nodeId } of removed) {
        await transaction
          .delete(objectiveOverlayTable)
          .where(
            and(
              eq(objectiveOverlayTable.userId, userId),
              eq(objectiveOverlayTable.nodeId, nodeId),
            ),
          );
      }
      return removed;
    });
  }

  async unkept(): Promise<OrphanedOverlay[]> {
    return this.database.orm
      .select({
        userId: objectiveOverlayOrphanTable.userId,
        nodeId: objectiveOverlayOrphanTable.nodeId,
        title: objectiveOverlayOrphanTable.title,
      })
      .from(objectiveOverlayOrphanTable)
      .where(isNull(objectiveOverlayOrphanTable.keptAt));
  }

  /** Conditions that hold when `nodeId` is in none of the initiative, epic or ticket tables. */
  private inNoTable(nodeId: AnyColumn): SQL[] {
    return [
      objectiveInitiativeTable,
      objectiveEpicTable,
      objectiveTicketTable,
    ].map((table) =>
      notExists(
        this.database.orm
          .select({ one: sql`1` })
          .from(table)
          .where(eq(table.nodeId, nodeId)),
      ),
    );
  }
}
