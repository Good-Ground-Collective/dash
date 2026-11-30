import {
  and,
  type AnyColumn,
  asc,
  desc,
  eq,
  isNull,
  lt,
  notExists,
  type SQL,
  sql,
} from 'drizzle-orm';

import type { OrphanedOverlay } from '#src/objectives/contracts/objective-orphans.ts';
import type { OrphanedObjective } from '#src/objectives/contracts/orphan-resolution.ts';
import type { Overlay } from '#src/objectives/contracts/objectives.ts';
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
import type { Transaction } from '#src/platform/services/replaced-rows/replaced-rows.ts';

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
  /** The person's orphans with what each overlay holds, newest first. */
  listFor(props: { userId: string }): Promise<OrphanedObjective[]>;
  /** Marks the person's orphan kept. Answers false, changing nothing, when they have no such orphan. */
  keep(props: { userId: string; nodeId: string }): Promise<boolean>;
  /** Deletes the person's overlay and orphan together. Answers false, changing nothing, when they have no such orphan. */
  discard(props: { userId: string; nodeId: string }): Promise<boolean>;
  /**
   * Locks the orphan, gives the target the orphan's fields and deletes the orphan's overlay and
   * the orphan, together, so two moves of one orphan can't both land.
   * Answers `'gone'`, changing nothing, when the person has no such orphan, and `'occupied'`,
   * changing nothing, when the target already has an overlay.
   */
  moveOverlay(props: {
    userId: string;
    nodeId: string;
    targetNodeId: string;
    fields: Omit<Overlay, 'id'>;
  }): Promise<Overlay | 'gone' | 'occupied'>;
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

  async listFor(props: { userId: string }): Promise<OrphanedObjective[]> {
    const orphan = objectiveOverlayOrphanTable;
    const rows = await this.database.orm
      .select({
        nodeId: orphan.nodeId,
        kind: orphan.kind,
        title: orphan.title,
        url: orphan.url,
        orphanedAt: orphan.orphanedAt,
        keptAt: orphan.keptAt,
        parked: objectiveOverlayTable.parked,
        manualProgress: objectiveOverlayTable.manualProgress,
        priority: objectiveOverlayTable.priority,
        dueDate: objectiveOverlayTable.dueDate,
      })
      .from(orphan)
      .innerJoin(
        objectiveOverlayTable,
        and(
          eq(objectiveOverlayTable.userId, orphan.userId),
          eq(objectiveOverlayTable.nodeId, orphan.nodeId),
        ),
      )
      .where(eq(orphan.userId, props.userId))
      .orderBy(desc(orphan.orphanedAt), asc(orphan.nodeId));
    return rows.map((row) => ({
      id: row.nodeId,
      kind: row.kind,
      title: row.title,
      url: row.url,
      orphanedAt: row.orphanedAt.toISOString(),
      kept: row.keptAt !== null,
      overlay: {
        parked: row.parked,
        manualProgress: row.manualProgress,
        priority: row.priority,
        dueDate: row.dueDate,
      },
    }));
  }

  async keep(props: { userId: string; nodeId: string }): Promise<boolean> {
    const kept = await this.database.orm
      .update(objectiveOverlayOrphanTable)
      .set({ keptAt: new Date() })
      .where(
        and(
          eq(objectiveOverlayOrphanTable.userId, props.userId),
          eq(objectiveOverlayOrphanTable.nodeId, props.nodeId),
        ),
      )
      .returning({ nodeId: objectiveOverlayOrphanTable.nodeId });
    return kept.length > 0;
  }

  async discard(props: { userId: string; nodeId: string }): Promise<boolean> {
    return this.database.orm.transaction(async (transaction) =>
      DrizzleObjectiveOrphanRepository.discardRows({ transaction, ...props }),
    );
  }

  async moveOverlay(props: {
    userId: string;
    nodeId: string;
    targetNodeId: string;
    fields: Omit<Overlay, 'id'>;
  }): Promise<Overlay | 'gone' | 'occupied'> {
    return this.database.orm.transaction(async (transaction) => {
      const [locked] = await transaction
        .select({ nodeId: objectiveOverlayOrphanTable.nodeId })
        .from(objectiveOverlayOrphanTable)
        .where(
          and(
            eq(objectiveOverlayOrphanTable.userId, props.userId),
            eq(objectiveOverlayOrphanTable.nodeId, props.nodeId),
          ),
        )
        .for('update');
      if (locked === undefined) {
        return 'gone';
      }

      const [moved] = await transaction
        .insert(objectiveOverlayTable)
        .values({
          userId: props.userId,
          nodeId: props.targetNodeId,
          ...props.fields,
        })
        .onConflictDoNothing()
        .returning();
      if (moved === undefined) {
        return 'occupied';
      }

      await DrizzleObjectiveOrphanRepository.discardRows({
        transaction,
        ...props,
      });
      return {
        id: moved.nodeId,
        parked: moved.parked,
        manualProgress: moved.manualProgress,
        priority: moved.priority,
        dueDate: moved.dueDate,
      };
    });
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

  /** Deletes the orphan in `transaction`, answering whether it existed. */
  private static async removeOrphan(props: {
    transaction: Transaction;
    userId: string;
    nodeId: string;
  }): Promise<boolean> {
    const removed = await props.transaction
      .delete(objectiveOverlayOrphanTable)
      .where(
        and(
          eq(objectiveOverlayOrphanTable.userId, props.userId),
          eq(objectiveOverlayOrphanTable.nodeId, props.nodeId),
        ),
      )
      .returning({ nodeId: objectiveOverlayOrphanTable.nodeId });
    return removed.length > 0;
  }

  private static async removeOverlay(props: {
    transaction: Transaction;
    userId: string;
    nodeId: string;
  }): Promise<void> {
    await props.transaction
      .delete(objectiveOverlayTable)
      .where(
        and(
          eq(objectiveOverlayTable.userId, props.userId),
          eq(objectiveOverlayTable.nodeId, props.nodeId),
        ),
      );
  }

  /** Deletes the orphan and, only if it existed, its overlay in `transaction`, answering whether the orphan existed. */
  private static async discardRows(props: {
    transaction: Transaction;
    userId: string;
    nodeId: string;
  }): Promise<boolean> {
    const removed = await DrizzleObjectiveOrphanRepository.removeOrphan(props);
    if (removed) {
      await DrizzleObjectiveOrphanRepository.removeOverlay(props);
    }
    return removed;
  }
}
