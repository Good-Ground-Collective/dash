import { and, asc, desc, eq, isNull, lt, type SQL } from 'drizzle-orm';

import type { OrphanedOverlay } from '#src/objectives/contracts/objective-orphans.ts';
import type { OrphanedObjective } from '#src/objectives/contracts/orphan-resolution.ts';
import type { Overlay } from '#src/objectives/contracts/objectives.ts';
import {
  objectiveOverlayOrphanTable,
  objectiveOverlayTable,
} from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import { OrphanConditions } from '#src/objectives/repositories/objective-orphans/orphan-conditions.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

export interface ObjectiveOrphanRepository {
  /**
   * Records an orphan, with no title or link, for every overlay whose node no connection of its
   * own workspace holds and that has none yet. Answers the orphans it recorded.
   */
  recordMissingNodes(): Promise<OrphanedOverlay[]>;
  /**
   * Deletes the overlay and the orphan of every orphan recorded before `orphanedBefore` that
   * nobody kept and whose node is still held by no connection of its workspace, together. Waits
   * while a connection of that workspace Dash reads, or has tried to, has never been read,
   * because it may hold the node. That wait has no limit: removal waits for as long as such a
   * connection is unread, though a member can still discard the orphan themselves. Answers the
   * workspaces and nodes it removed.
   */
  removeUnkept(props: {
    orphanedBefore: Date;
  }): Promise<{ workspaceId: string; nodeId: string }[]>;
  /** The workspace's orphans with what each overlay holds, newest first. */
  listFor(props: { workspaceId: string }): Promise<OrphanedObjective[]>;
  /** Marks the workspace's orphan kept by `userId`. Answers false, changing nothing, when it has no such orphan. */
  keep(props: {
    workspaceId: string;
    userId: string;
    nodeId: string;
  }): Promise<boolean>;
  /** Deletes the workspace's overlay and orphan together. Answers false, changing nothing, when it has no such orphan. */
  discard(props: { workspaceId: string; nodeId: string }): Promise<boolean>;
  /**
   * Locks the orphan, gives the target the orphan's fields as edited by `userId` and deletes the
   * orphan's overlay and the orphan, together, so two moves of one orphan can't both land.
   * Answers `'gone'`, changing nothing, when the workspace has no such orphan, and `'occupied'`,
   * changing nothing, when the target already has an overlay.
   */
  moveOverlay(props: {
    workspaceId: string;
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
    const heldNowhereInWorkspace = OrphanConditions.heldNowhereInWorkspace({
      executor: this.database.system,
      row: overlay,
    });

    const missing = await this.database.system
      .select({
        workspaceId: overlay.workspaceId,
        nodeId: overlay.nodeId,
        updatedBy: overlay.updatedBy,
      })
      .from(overlay)
      .leftJoin(
        objectiveOverlayOrphanTable,
        and(
          eq(objectiveOverlayOrphanTable.workspaceId, overlay.workspaceId),
          eq(objectiveOverlayOrphanTable.nodeId, overlay.nodeId),
        ),
      )
      .where(
        and(
          isNull(objectiveOverlayOrphanTable.workspaceId),
          ...heldNowhereInWorkspace,
        ),
      );
    if (missing.length === 0) {
      return [];
    }

    return this.database.system
      .insert(objectiveOverlayOrphanTable)
      .values(missing)
      .onConflictDoNothing()
      .returning({
        workspaceId: objectiveOverlayOrphanTable.workspaceId,
        nodeId: objectiveOverlayOrphanTable.nodeId,
        title: objectiveOverlayOrphanTable.title,
      });
  }

  async removeUnkept(props: {
    orphanedBefore: Date;
  }): Promise<{ workspaceId: string; nodeId: string }[]> {
    return this.database.system.transaction(async (transaction) => {
      const removed = await transaction
        .delete(objectiveOverlayOrphanTable)
        .where(
          and(
            isNull(objectiveOverlayOrphanTable.keptAt),
            lt(objectiveOverlayOrphanTable.orphanedAt, props.orphanedBefore),
            ...OrphanConditions.heldNowhereInWorkspace({
              executor: transaction,
              row: objectiveOverlayOrphanTable,
            }),
            OrphanConditions.everyConnectionRead({
              executor: transaction,
              workspaceId: objectiveOverlayOrphanTable.workspaceId,
            }),
          ),
        )
        .returning({
          workspaceId: objectiveOverlayOrphanTable.workspaceId,
          nodeId: objectiveOverlayOrphanTable.nodeId,
        });
      for (const row of removed) {
        await DrizzleObjectiveOrphanRepository.removeOverlay({
          transaction,
          ...row,
        });
      }
      return removed;
    });
  }

  async listFor(props: { workspaceId: string }): Promise<OrphanedObjective[]> {
    const orphan = objectiveOverlayOrphanTable;
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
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
            eq(objectiveOverlayTable.workspaceId, orphan.workspaceId),
            eq(objectiveOverlayTable.nodeId, orphan.nodeId),
          ),
        )
        .where(eq(orphan.workspaceId, props.workspaceId))
        .orderBy(desc(orphan.orphanedAt), asc(orphan.nodeId)),
    );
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

  async keep(props: {
    workspaceId: string;
    userId: string;
    nodeId: string;
  }): Promise<boolean> {
    const kept = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(objectiveOverlayOrphanTable)
        .set({ keptAt: new Date(), updatedBy: props.userId })
        .where(DrizzleObjectiveOrphanRepository.orphanOf(props))
        .returning({ nodeId: objectiveOverlayOrphanTable.nodeId }),
    );
    return kept.length > 0;
  }

  async discard(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<boolean> {
    return this.database.inWorkspace(props.workspaceId, (transaction) =>
      DrizzleObjectiveOrphanRepository.discardRows({ transaction, ...props }),
    );
  }

  async moveOverlay(props: {
    workspaceId: string;
    userId: string;
    nodeId: string;
    targetNodeId: string;
    fields: Omit<Overlay, 'id'>;
  }): Promise<Overlay | 'gone' | 'occupied'> {
    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      const [locked] = await transaction
        .select({ nodeId: objectiveOverlayOrphanTable.nodeId })
        .from(objectiveOverlayOrphanTable)
        .where(DrizzleObjectiveOrphanRepository.orphanOf(props))
        .for('update');
      if (locked === undefined) {
        return 'gone';
      }

      const [moved] = await transaction
        .insert(objectiveOverlayTable)
        .values({
          workspaceId: props.workspaceId,
          updatedBy: props.userId,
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

  private static orphanOf(props: {
    workspaceId: string;
    nodeId: string;
  }): SQL | undefined {
    return and(
      eq(objectiveOverlayOrphanTable.workspaceId, props.workspaceId),
      eq(objectiveOverlayOrphanTable.nodeId, props.nodeId),
    );
  }

  /** Deletes the orphan in `transaction`, answering whether it existed. */
  private static async removeOrphan(props: {
    transaction: Transaction;
    workspaceId: string;
    nodeId: string;
  }): Promise<boolean> {
    const removed = await props.transaction
      .delete(objectiveOverlayOrphanTable)
      .where(DrizzleObjectiveOrphanRepository.orphanOf(props))
      .returning({ nodeId: objectiveOverlayOrphanTable.nodeId });
    return removed.length > 0;
  }

  private static async removeOverlay(props: {
    transaction: Transaction;
    workspaceId: string;
    nodeId: string;
  }): Promise<void> {
    await props.transaction
      .delete(objectiveOverlayTable)
      .where(
        and(
          eq(objectiveOverlayTable.workspaceId, props.workspaceId),
          eq(objectiveOverlayTable.nodeId, props.nodeId),
        ),
      );
  }

  /** Deletes the orphan and, only if it existed, its overlay in `transaction`, answering whether the orphan existed. */
  private static async discardRows(props: {
    transaction: Transaction;
    workspaceId: string;
    nodeId: string;
  }): Promise<boolean> {
    const removed = await DrizzleObjectiveOrphanRepository.removeOrphan(props);
    if (removed) {
      await DrizzleObjectiveOrphanRepository.removeOverlay(props);
    }
    return removed;
  }
}
