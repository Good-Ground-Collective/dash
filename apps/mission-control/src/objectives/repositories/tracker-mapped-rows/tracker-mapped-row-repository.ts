import type { WorkItemStage } from '@dash/integrations-core';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import type { MappedItem } from '#src/objectives/contracts/tracker-mappings/mapped-item.ts';
import {
  objectiveEpicTable,
  objectiveInitiativeTable,
  objectiveSyncTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { TrackerMappingLock } from '#src/objectives/repositories/tracker-mapped-rows/tracker-mapping-lock.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';

const mappedTables = {
  initiative: objectiveInitiativeTable,
  epic: objectiveEpicTable,
  ticket: objectiveTicketTable,
} as const;

export type MappedRowLevel = keyof typeof mappedTables;

export interface MappedRow extends MappedItem {
  level: MappedRowLevel;
  connectionId: string;
  nodeId: string;
}

/** The stored initiative, epic and ticket rows that follow a mapping. */
export interface TrackerMappedRowRepository {
  /**
   * Waits for every read the workspace's connections are storing to finish, a connection's first
   * one included, and holds off new ones until the transaction ends. A read that is storing may
   * be the first to bring a scope to its connection, so every connection is held, not only those
   * with rows in one.
   */
  holdReads(props: {
    workspaceId: string;
    transaction: Transaction;
  }): Promise<void>;
  /** The rows of the scope across the workspace's connections. */
  inScope(props: {
    workspaceId: string;
    scopeKey: string;
    transaction: Transaction;
  }): Promise<MappedRow[]>;
  moveTo(props: {
    stage: WorkItemStage;
    rows: readonly MappedRow[];
    transaction: Transaction;
  }): Promise<void>;
}

const drizzleTrackerMappedRowRepositoryPropsSchema = z.object({});

export class DrizzleTrackerMappedRowRepository implements TrackerMappedRowRepository {
  constructor(
    props: z.input<typeof drizzleTrackerMappedRowRepositoryPropsSchema> = {},
  ) {
    drizzleTrackerMappedRowRepositoryPropsSchema.parse(props);
  }

  /** Locks in connection order, so two mapping changes never deadlock. */
  async holdReads(props: {
    workspaceId: string;
    transaction: Transaction;
  }): Promise<void> {
    await TrackerMappingLock.claim(props);
    await props.transaction
      .select({ connectionId: objectiveSyncTable.connectionId })
      .from(objectiveSyncTable)
      .innerJoin(
        connectionTable,
        eq(connectionTable.id, objectiveSyncTable.connectionId),
      )
      .where(eq(connectionTable.workspaceId, props.workspaceId))
      .orderBy(asc(objectiveSyncTable.connectionId))
      .for('update', { of: objectiveSyncTable });
  }

  async inScope(props: {
    workspaceId: string;
    scopeKey: string;
    transaction: Transaction;
  }): Promise<MappedRow[]> {
    const found: MappedRow[] = [];
    for (const level of ['initiative', 'epic', 'ticket'] as const) {
      const table = mappedTables[level];
      const rows = await props.transaction
        .select({
          connectionId: table.connectionId,
          nodeId: table.nodeId,
          state: table.state,
          stage: table.stage,
          statusName: table.statusName,
          statusCategory: table.statusCategory,
          statusLabels: table.statusLabels,
          projectStatus: table.projectStatus,
        })
        .from(table)
        .innerJoin(connectionTable, eq(connectionTable.id, table.connectionId))
        .where(
          and(
            eq(connectionTable.workspaceId, props.workspaceId),
            eq(table.scopeKey, props.scopeKey),
          ),
        );
      found.push(...rows.map((row) => ({ level, ...row })));
    }
    return found;
  }

  async moveTo(props: {
    stage: WorkItemStage;
    rows: readonly MappedRow[];
    transaction: Transaction;
  }): Promise<void> {
    const places = Map.groupBy(props.rows, ({ level, connectionId }) =>
      JSON.stringify([level, connectionId]),
    );
    for (const rows of places.values()) {
      // SAFETY: a group holds at least the row that made it.
      const { level, connectionId } = rows[0]!;
      const table = mappedTables[level];
      await props.transaction
        .update(table)
        .set({ stage: props.stage })
        .where(
          and(
            eq(table.connectionId, connectionId),
            inArray(
              table.nodeId,
              rows.map(({ nodeId }) => nodeId),
            ),
          ),
        );
    }
  }
}
