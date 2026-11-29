import { and, eq, inArray, isNull, lt, lte, sql } from 'drizzle-orm';

import type {
  OrphanedOverlay,
  RestoredOverlay,
} from '#src/objectives/contracts/objective-orphans.ts';
import type { ObjectiveRecords } from '#src/objectives/contracts/objective-records.ts';
import {
  objectiveOverlayOrphanTable,
  objectiveOverlayTable,
} from '#src/objectives/repositories/objective-overlays/objective-overlays-table.ts';
import {
  objectiveActivityTable,
  objectiveEpicTable,
  objectiveInitiativeTable,
  objectivePlacementTable,
  objectiveSyncTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import {
  ReplacedRows,
  type Transaction,
} from '#src/platform/services/replaced-rows/replaced-rows.ts';

const prunedTables = [
  objectiveInitiativeTable,
  objectiveEpicTable,
  objectivePlacementTable,
  objectiveTicketTable,
  objectiveActivityTable,
] as const;

const keptAttempt = sql.raw(
  'greatest("objective_sync"."last_attempted_at", excluded."last_attempted_at")',
);

export interface ObjectiveReplacement {
  applied: boolean;
  orphaned: OrphanedOverlay[];
  restored: RestoredOverlay[];
}

export interface ObjectiveRecordWriter {
  /**
   * Upserts what a read found, keyed on tracker node ids, and prunes every row of the
   * connection that read didn't report. Dash's overlays live elsewhere and are never pruned;
   * an overlay whose initiative or epic is pruned is recorded as `orphaned` with the title it
   * last had, and one whose node the read reports again is `restored`.
   * A read that started before the one already stored is dropped, so an overlapping slow
   * read never brings back rows a newer one pruned.
   */
  replace(props: {
    connectionId: string;
    records: ObjectiveRecords;
    truncated: boolean;
    syncedAt: Date;
  }): Promise<ObjectiveReplacement>;
  /** Notes a failed read. The rows from the last good read stay, and a failure older than that read is dropped. */
  recordFailure(props: {
    connectionId: string;
    error: string;
    attemptedAt: Date;
  }): Promise<void>;
}

export class DrizzleObjectiveRecordWriter implements ObjectiveRecordWriter {
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async replace(props: {
    connectionId: string;
    records: ObjectiveRecords;
    truncated: boolean;
    syncedAt: Date;
  }): Promise<ObjectiveReplacement> {
    const { connectionId, syncedAt } = props;
    return this.database.orm.transaction(async (transaction) => {
      await transaction
        .insert(objectiveSyncTable)
        .values({ connectionId, lastAttemptedAt: syncedAt })
        .onConflictDoNothing();
      const [stored] = await transaction
        .select({ lastSyncedAt: objectiveSyncTable.lastSyncedAt })
        .from(objectiveSyncTable)
        .where(eq(objectiveSyncTable.connectionId, connectionId))
        .for('update');
      if (
        stored?.lastSyncedAt !== null &&
        stored?.lastSyncedAt !== undefined &&
        stored.lastSyncedAt > syncedAt
      ) {
        return { applied: false, orphaned: [], restored: [] };
      }

      await DrizzleObjectiveRecordWriter.upsertAll({ transaction, ...props });
      const orphaned = await DrizzleObjectiveRecordWriter.recordOrphans({
        transaction,
        connectionId,
        syncedAt,
      });
      const restored = await DrizzleObjectiveRecordWriter.clearRestored({
        transaction,
        connectionId,
        syncedAt,
      });
      for (const table of prunedTables) {
        await transaction
          .delete(table)
          .where(
            and(
              eq(table.connectionId, connectionId),
              lt(table.syncedAt, syncedAt),
            ),
          );
      }
      await DrizzleObjectiveRecordWriter.recordSync({ transaction, ...props });
      return { applied: true, orphaned, restored };
    });
  }

  async recordFailure(props: {
    connectionId: string;
    error: string;
    attemptedAt: Date;
  }): Promise<void> {
    await this.database.orm
      .insert(objectiveSyncTable)
      .values({
        connectionId: props.connectionId,
        lastAttemptedAt: props.attemptedAt,
        lastError: props.error,
      })
      .onConflictDoUpdate({
        target: objectiveSyncTable.connectionId,
        set: { lastAttemptedAt: keptAttempt, lastError: props.error },
        setWhere: sql`${isNull(objectiveSyncTable.lastSyncedAt)} or ${lte(
          objectiveSyncTable.lastSyncedAt,
          props.attemptedAt,
        )}`,
      });
  }

  /** Records an orphan, with its last title and link, for each overlay on an initiative or epic this read prunes. */
  private static async recordOrphans(props: {
    transaction: Transaction;
    connectionId: string;
    syncedAt: Date;
  }): Promise<OrphanedOverlay[]> {
    const { transaction, connectionId, syncedAt } = props;
    const orphaned: OrphanedOverlay[] = [];
    const levels = [
      { kind: 'initiative', table: objectiveInitiativeTable },
      { kind: 'epic', table: objectiveEpicTable },
    ] as const;
    for (const { kind, table } of levels) {
      const pruned = await transaction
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
          ),
        );
      for (const row of pruned) {
        const [inserted] = await transaction
          .insert(objectiveOverlayOrphanTable)
          .values({ ...row, kind })
          .onConflictDoNothing()
          .returning({
            userId: objectiveOverlayOrphanTable.userId,
            nodeId: objectiveOverlayOrphanTable.nodeId,
            title: objectiveOverlayOrphanTable.title,
          });
        if (inserted !== undefined) {
          orphaned.push(inserted);
        }
      }
    }
    return orphaned;
  }

  /** Deletes the orphans of nodes this connection reports again. */
  private static async clearRestored(props: {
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

  private static async recordSync(props: {
    transaction: Transaction;
    connectionId: string;
    truncated: boolean;
    syncedAt: Date;
  }): Promise<void> {
    const sync = { lastSyncedAt: props.syncedAt, truncated: props.truncated };
    await props.transaction
      .insert(objectiveSyncTable)
      .values({
        connectionId: props.connectionId,
        ...sync,
        lastAttemptedAt: props.syncedAt,
        lastError: null,
      })
      .onConflictDoUpdate({
        target: objectiveSyncTable.connectionId,
        set: {
          ...sync,
          lastAttemptedAt: keptAttempt,
          lastError: sql.raw(
            'case when "objective_sync"."last_attempted_at" > excluded."last_attempted_at" then "objective_sync"."last_error" end',
          ),
        },
      });
  }

  private static async upsertAll(props: {
    transaction: Transaction;
    connectionId: string;
    records: ObjectiveRecords;
    syncedAt: Date;
  }): Promise<void> {
    const { transaction, records } = props;
    const stamp = {
      connectionId: props.connectionId,
      syncedAt: props.syncedAt,
    };
    const stamped = <T extends object>(record: T) => ({ ...record, ...stamp });
    const dated = <T extends { lastActivityAt: string }>(record: T) => ({
      ...stamped(record),
      lastActivityAt: new Date(record.lastActivityAt),
    });

    const writes = [
      { table: objectiveInitiativeTable, rows: records.initiatives.map(dated) },
      { table: objectiveEpicTable, rows: records.epics.map(dated) },
      { table: objectivePlacementTable, rows: records.placements.map(stamped) },
      { table: objectiveTicketTable, rows: records.tickets.map(dated) },
      {
        table: objectiveActivityTable,
        rows: records.activity.map((activity) => ({
          ...stamped(activity),
          occurredAt: new Date(activity.occurredAt),
        })),
      },
    ] as const;
    for (const { table, rows } of writes) {
      await ReplacedRows.upsert({ transaction, table, rows });
    }
  }
}
