import {
  and,
  type AnyColumn,
  eq,
  isNotNull,
  isNull,
  notExists,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  objectiveEpicTable,
  objectiveInitiativeTable,
  objectiveSyncTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { readableConnection } from '#src/objectives/repositories/objective-records/readable-connection.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** What a row keyed on a workspace and a node must meet to be orphaned, or removed as one. */
export class OrphanConditions {
  /** Conditions that together hold when no connection of the row's workspace has its node in the initiative, epic or ticket tables, however that connection's last read went. */
  static heldNowhereInWorkspace(props: {
    executor: DatabaseExecutor;
    row: { workspaceId: AnyColumn; nodeId: AnyColumn };
  }): SQL[] {
    const { executor, row } = props;
    return [
      objectiveInitiativeTable,
      objectiveEpicTable,
      objectiveTicketTable,
    ].map((table) =>
      notExists(
        executor
          .select({ one: sql`1` })
          .from(table)
          .innerJoin(
            connectionTable,
            eq(connectionTable.id, table.connectionId),
          )
          .where(
            and(
              eq(connectionTable.workspaceId, row.workspaceId),
              eq(table.nodeId, row.nodeId),
            ),
          ),
      ),
    );
  }

  /**
   * Holds when the workspace has no connection still waiting for its first good read of
   * objectives. A connection is waiting when Dash has tried it and never managed, or can read
   * it and hasn't tried yet. One Dash can't read and never tried will not be read, so it is
   * not waited for. The wait has no limit: a connection that stays unread may hold the node, so
   * it holds back removal for as long as it is unread. A member can still discard the orphan.
   */
  static everyConnectionRead(props: {
    executor: DatabaseExecutor;
    workspaceId: AnyColumn;
  }): SQL {
    return notExists(
      props.executor
        .select({ one: sql`1` })
        .from(connectionTable)
        .leftJoin(
          objectiveSyncTable,
          eq(objectiveSyncTable.connectionId, connectionTable.id),
        )
        .where(
          and(
            eq(connectionTable.workspaceId, props.workspaceId),
            isNull(objectiveSyncTable.lastSyncedAt),
            or(isNotNull(objectiveSyncTable.connectionId), readableConnection),
          ),
        ),
    );
  }
}
