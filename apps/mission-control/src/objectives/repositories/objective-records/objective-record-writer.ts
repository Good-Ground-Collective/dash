import { and, eq, isNull, lt, lte, sql } from 'drizzle-orm';

import type { ObjectiveRecords } from '#src/objectives/contracts/objective-records.ts';
import { objectiveDependencyTable } from '#src/objectives/repositories/objective-dependencies/objective-dependencies-table.ts';
import { JiraSiteCheckRecorder } from '#src/objectives/repositories/objective-records/jira-site-check-recorder.ts';
import { ObjectiveDetailRows } from '#src/objectives/repositories/objective-records/objective-detail-rows.ts';
import { ObjectiveOrphanRecorder } from '#src/objectives/repositories/objective-records/objective-orphan-recorder.ts';
import {
  objectiveActivityTable,
  objectiveDetailTable,
  objectiveEpicTable,
  objectiveInitiativeTable,
  objectivePlacementTable,
  objectiveSyncTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { TrackerMappingLock } from '#src/objectives/repositories/tracker-mapped-rows/tracker-mapping-lock.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';
import { ReplacedRows } from '#src/platform/services/replaced-rows/replaced-rows.ts';

const prunedTables = [
  objectiveInitiativeTable,
  objectiveEpicTable,
  objectivePlacementTable,
  objectiveTicketTable,
  objectiveDependencyTable,
  objectiveActivityTable,
  objectiveDetailTable,
] as const;

const keptAttempt = sql.raw(
  'greatest("objective_sync"."last_attempted_at", excluded."last_attempted_at")',
);

export interface ObjectiveReplacement {
  applied: boolean;
}

/**
 * Applies the stages the workspace's organization or space mappings give, and the priorities the
 * connection's owner mapped, to the records of a read, inside the transaction that stores them.
 */
export type ObjectiveRestage = (props: {
  records: ObjectiveRecords;
  transaction?: Transaction | undefined;
}) => Promise<ObjectiveRecords>;

export interface ObjectiveRecordWriter {
  /**
   * Upserts what a read found, keyed on tracker node ids, and prunes every row of the
   * connection that read didn't report. Dash's overlays live elsewhere and are never pruned;
   * an overlay whose initiative or epic is pruned is recorded as an orphan with the title it
   * last had, and the orphan of a node the read reports again is deleted.
   * `droppedKeys` are the followed keys the provider said it could not find; each good read replaces them whole.
   * A read that started before the one already stored is dropped, so an overlapping slow
   * read never brings back rows a newer one pruned. `restage` runs once the connection's rows
   * are locked and the read is known to be the newest. A read with a `restage` and a change to
   * the workspace's mappings wait for each other, so neither misses the other's rows.
   */
  replace(props: {
    workspaceId: string;
    connectionId: string;
    records: ObjectiveRecords;
    restage?: ObjectiveRestage;
    truncated: boolean;
    droppedKeys: readonly string[];
    syncedAt: Date;
  }): Promise<ObjectiveReplacement>;
  /**
   * Notes a failed read, or a good read that left the provider's budget nearly spent. The rows
   * from the last good read stay, and a failure older than that read is dropped. With
   * `rateLimitedUntil`, no read of the connection starts before then; without it, any earlier
   * pause ends.
   */
  recordFailure(props: {
    workspaceId: string;
    connectionId: string;
    error: string;
    attemptedAt: Date;
    rateLimitedUntil?: Date;
  }): Promise<void>;
}

export class DrizzleObjectiveRecordWriter implements ObjectiveRecordWriter {
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async replace(props: {
    workspaceId: string;
    connectionId: string;
    records: ObjectiveRecords;
    restage?: ObjectiveRestage;
    truncated: boolean;
    droppedKeys: readonly string[];
    syncedAt: Date;
  }): Promise<ObjectiveReplacement> {
    const { connectionId, syncedAt } = props;
    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      if (props.restage !== undefined) {
        await TrackerMappingLock.share({ connectionId, transaction });
      }
      await transaction
        .insert(objectiveSyncTable)
        .values({ connectionId, lastAttemptedAt: syncedAt })
        .onConflictDoNothing();
      const [stored] = await transaction
        .select({ lastSyncedAt: objectiveSyncTable.lastSyncedAt })
        .from(objectiveSyncTable)
        .where(eq(objectiveSyncTable.connectionId, connectionId))
        .for('update');
      if (stored?.lastSyncedAt && stored.lastSyncedAt > syncedAt) {
        return { applied: false };
      }

      const records =
        (await props.restage?.({ records: props.records, transaction })) ??
        props.records;
      await DrizzleObjectiveRecordWriter.upsertAll({
        transaction,
        ...props,
        records,
      });
      await ObjectiveOrphanRecorder.record({
        transaction,
        connectionId,
        syncedAt,
      });
      await ObjectiveOrphanRecorder.clearRestored({
        transaction,
        connectionId,
        syncedAt,
      });
      await DrizzleObjectiveRecordWriter.prune({
        transaction,
        connectionId,
        syncedAt,
      });
      await DrizzleObjectiveRecordWriter.recordSync({ transaction, ...props });
      await JiraSiteCheckRecorder.record({
        transaction,
        connectionId,
        syncedAt,
      });
      return { applied: true };
    });
  }

  async recordFailure(props: {
    workspaceId: string;
    connectionId: string;
    error: string;
    attemptedAt: Date;
    rateLimitedUntil?: Date;
  }): Promise<void> {
    const rateLimitedUntil = props.rateLimitedUntil ?? null;
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(objectiveSyncTable)
        .values({
          connectionId: props.connectionId,
          lastAttemptedAt: props.attemptedAt,
          lastError: props.error,
          rateLimitedUntil,
        })
        .onConflictDoUpdate({
          target: objectiveSyncTable.connectionId,
          set: {
            lastAttemptedAt: keptAttempt,
            lastError: props.error,
            rateLimitedUntil,
          },
          setWhere: sql`${isNull(objectiveSyncTable.lastSyncedAt)} or ${lte(
            objectiveSyncTable.lastSyncedAt,
            props.attemptedAt,
          )}`,
        }),
    );
  }

  private static async recordSync(props: {
    transaction: Transaction;
    connectionId: string;
    truncated: boolean;
    droppedKeys: readonly string[];
    syncedAt: Date;
  }): Promise<void> {
    const sync = {
      lastSyncedAt: props.syncedAt,
      truncated: props.truncated,
      droppedKeys: [...props.droppedKeys],
      rateLimitedUntil: null,
    };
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

  private static async prune(props: {
    transaction: Transaction;
    connectionId: string;
    syncedAt: Date;
  }): Promise<void> {
    for (const table of prunedTables) {
      await props.transaction
        .delete(table)
        .where(
          and(
            eq(table.connectionId, props.connectionId),
            lt(table.syncedAt, props.syncedAt),
          ),
        );
    }
  }

  /** Each placement with its place among the placements of its epic, in the order the read gave them. */
  private static positioned(
    placements: ObjectiveRecords['placements'],
  ): (ObjectiveRecords['placements'][number] & { position: number })[] {
    const counts = new Map<string, number>();
    return placements.map((placement) => {
      const position = counts.get(placement.epicNodeId) ?? 0;
      counts.set(placement.epicNodeId, position + 1);
      return { ...placement, position };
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
      {
        table: objectivePlacementTable,
        rows: DrizzleObjectiveRecordWriter.positioned(records.placements).map(
          stamped,
        ),
      },
      { table: objectiveTicketTable, rows: records.tickets.map(dated) },
      {
        table: objectiveDependencyTable,
        rows: records.dependencies.map(stamped),
      },
      {
        table: objectiveActivityTable,
        rows: records.activity.map((activity) => ({
          ...stamped(activity),
          occurredAt: new Date(activity.occurredAt),
        })),
      },
      {
        table: objectiveDetailTable,
        rows: records.details.map((detail) =>
          ObjectiveDetailRows.stored({ detail, ...stamp }),
        ),
      },
    ] as const;
    for (const { table, rows } of writes) {
      await ReplacedRows.upsert({ transaction, table, rows });
    }
  }
}
