import type { ProviderId } from '@dash/integrations-core';
import { and, asc, eq, inArray, isNotNull, type SQL, sql } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import type {
  DetailRecord,
  ObjectiveMarkRecord,
  ObjectiveRecords,
  ObjectiveSyncTarget,
} from '#src/objectives/contracts/objective-records.ts';
import { DistinctObjectives } from '#src/objectives/definitions/distinct-objectives/distinct-objectives.ts';
import { connectionPrecedence } from '#src/objectives/repositories/objective-records/connection-precedence.ts';
import {
  objectiveActivityTable,
  objectiveDetailTable,
  objectiveEpicTable,
  objectiveInitiativeTable,
  objectivePlacementTable,
  objectiveSyncTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { ObjectiveDetailRows } from '#src/objectives/repositories/objective-records/objective-detail-rows.ts';
import { readableConnection } from '#src/objectives/repositories/objective-records/readable-connection.ts';
import { ObjectiveRecordRows } from '#src/objectives/repositories/objective-records/objective-record-rows.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

/**
 * What `recordsFor` returns of an objective's records: everything but the descriptions and
 * Engineers, which `detailFor` reads one objective at a time, and the blocked-by edges, which the
 * dependency reader reads. `sandboxMarks` holds the objectives that are marked.
 */
export type StoredObjectiveRecords = Omit<
  ObjectiveRecords,
  'details' | 'dependencies'
> & { sandboxMarks: readonly ObjectiveMarkRecord[] };

/** The epics, initiatives and placements of one readable connection Dash has tried to read, with no tickets or activity. */
export interface ConnectionPlacements {
  connectionId: string;
  provider: ProviderId;
  /** The Jira site the connection reads, or null for a tracker with no site. */
  site: string | null;
  lastError: string | null;
  records: Pick<StoredObjectiveRecords, 'initiatives' | 'epics' | 'placements'>;
}

/** A workspace's connection whose tracker Dash has tried to read, how that went, and what the last good read found. */
export interface ConnectionObjectives {
  connectionId: string;
  provider: ProviderId;
  accountLogin: string;
  /** The Jira site the connection reads, or null for a tracker with no site. */
  site: string | null;
  lastSyncedAt: string | null;
  lastAttemptedAt: string;
  lastError: string | null;
  truncated: boolean | null;
  droppedKeys: string[];
  records: StoredObjectiveRecords;
}

export interface ObjectiveRecordReader {
  /** Connections of `providers` Dash can read a tracker for, least recently tried first, so a capped run still reaches every one in turn. */
  syncTargets(props: {
    providers: readonly string[];
    connectionId?: string;
    installationId?: string;
    workspaceId?: string;
    /** Only Jira connections holding a credential for this site, whatever its letter case. */
    site?: string;
    limit: number;
  }): Promise<ObjectiveSyncTarget[]>;
  /**
   * Every readable connection of the workspace that has been read for objectives, with its stored
   * records, in `connectionPrecedence` order and with each objective once, as `DistinctObjectives`
   * keeps them. The records carry no `details` or `dependencies`; `detailFor` reads one
   * objective's details.
   */
  recordsFor(props: { workspaceId: string }): Promise<ConnectionObjectives[]>;
  /** The epics, initiatives and placements of every readable connection of the workspace that has been read for objectives, which is what `recordsFor` holds of them without the tickets and activity. */
  placementsFor(props: {
    workspaceId: string;
  }): Promise<ConnectionPlacements[]>;
  /** The description and Engineer stored for the initiative or epic `nodeId`, if a readable connection of the workspace has it. Null otherwise. */
  detailFor(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<DetailRecord | null>;
}

export class DrizzleObjectiveRecordReader implements ObjectiveRecordReader {
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async syncTargets(props: {
    providers: readonly string[];
    connectionId?: string;
    installationId?: string;
    workspaceId?: string;
    site?: string;
    limit: number;
  }): Promise<ObjectiveSyncTarget[]> {
    if (props.providers.length === 0) {
      return [];
    }
    const filters: (SQL | undefined)[] = [
      readableConnection,
      inArray(connectionTable.provider, [...props.providers]),
    ];
    if (props.connectionId !== undefined) {
      filters.push(eq(connectionTable.id, props.connectionId));
    }
    if (props.installationId !== undefined) {
      filters.push(eq(connectionTable.installationId, props.installationId));
    }
    if (props.workspaceId !== undefined) {
      filters.push(eq(connectionTable.workspaceId, props.workspaceId));
    }
    if (props.site !== undefined) {
      filters.push(
        sql`exists (select 1 from ${connectionJiraCredentialTable} where ${connectionJiraCredentialTable.connectionId} = ${connectionTable.id} and lower(${connectionJiraCredentialTable.site}) = ${props.site.toLowerCase()})`,
      );
    }

    const targets = (executor: DatabaseExecutor) =>
      executor
        .select({ connection: connectionTable, sync: objectiveSyncTable })
        .from(connectionTable)
        .leftJoin(
          objectiveSyncTable,
          eq(objectiveSyncTable.connectionId, connectionTable.id),
        )
        .where(and(...filters))
        .orderBy(sql`${objectiveSyncTable.lastAttemptedAt} asc nulls first`)
        .limit(props.limit);
    const rows = await (props.workspaceId === undefined
      ? targets(this.database.system)
      : this.database.inWorkspace(props.workspaceId, targets));
    return rows.map(({ connection, sync }) => ({
      connectionId: connection.id,
      workspaceId: connection.workspaceId,
      provider: connection.provider,
      installationId: connection.installationId,
      account: { login: connection.accountLogin, kind: connection.accountKind },
      connectedBy: connection.connectedBy,
      suspended: connection.suspended,
      lastAttemptedAt: sync?.lastAttemptedAt ?? null,
      rateLimitedUntil: sync?.rateLimitedUntil ?? null,
    }));
  }

  async recordsFor(props: {
    workspaceId: string;
  }): Promise<ConnectionObjectives[]> {
    const { connections, rows } = await this.readWithin(
      props.workspaceId,
      (tx, ids) => this.rowsWithin(tx, ids),
    );

    const read = connections.map(({ connection, sync, site }) => {
      const of = <T extends { connectionId: string }>(table: readonly T[]) =>
        table.filter((row) => row.connectionId === connection.id);
      return {
        connectionId: connection.id,
        provider: connection.provider,
        accountLogin: connection.accountLogin,
        site,
        lastSyncedAt: sync.lastSyncedAt?.toISOString() ?? null,
        lastAttemptedAt: sync.lastAttemptedAt.toISOString(),
        lastError: sync.lastError,
        truncated: sync.truncated,
        droppedKeys: sync.droppedKeys,
        records: {
          initiatives: of(rows.initiatives).map(ObjectiveRecordRows.initiative),
          epics: of(rows.epics).map(ObjectiveRecordRows.epic),
          placements: of(rows.placements).map(ObjectiveRecordRows.placement),
          tickets: of(rows.tickets).map(ObjectiveRecordRows.ticket),
          activity: of(rows.activity).map(ObjectiveRecordRows.activity),
          sandboxMarks: of(rows.sandboxMarks).map(({ nodeId, sandbox }) => ({
            nodeId,
            sandbox,
          })),
        },
      };
    });
    return DistinctObjectives.of(read);
  }

  async placementsFor(props: {
    workspaceId: string;
  }): Promise<ConnectionPlacements[]> {
    const { connections, rows } = await this.readWithin(
      props.workspaceId,
      (tx, ids) => this.placementRowsWithin(tx, ids),
    );

    const read = connections.map(({ connection, sync, site }) => {
      const of = <T extends { connectionId: string }>(table: readonly T[]) =>
        table.filter((row) => row.connectionId === connection.id);
      return {
        connectionId: connection.id,
        provider: connection.provider,
        site,
        lastError: sync.lastError,
        records: {
          initiatives: of(rows.initiatives).map(ObjectiveRecordRows.initiative),
          epics: of(rows.epics).map(ObjectiveRecordRows.epic),
          placements: of(rows.placements).map(ObjectiveRecordRows.placement),
        },
      };
    });
    return DistinctObjectives.of(read);
  }

  async detailFor(props: {
    workspaceId: string;
    nodeId: string;
  }): Promise<DetailRecord | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ detail: objectiveDetailTable })
        .from(objectiveDetailTable)
        .innerJoin(
          connectionTable,
          eq(connectionTable.id, objectiveDetailTable.connectionId),
        )
        .leftJoin(
          objectiveSyncTable,
          eq(objectiveSyncTable.connectionId, connectionTable.id),
        )
        .where(
          and(
            eq(connectionTable.workspaceId, props.workspaceId),
            readableConnection,
            eq(objectiveDetailTable.nodeId, props.nodeId),
          ),
        )
        .orderBy(...connectionPrecedence)
        .limit(1),
    );
    return row === undefined ? null : ObjectiveDetailRows.record(row.detail);
  }

  /**
   * The workspace's readable connections that have been read, and what `read` finds for them,
   * together.
   */
  private async readWithin<T>(
    workspaceId: string,
    read: (executor: DatabaseExecutor, ids: string[]) => Promise<T>,
  ) {
    return this.database.inWorkspace(workspaceId, async (tx) => {
      const connections = await this.readConnections(tx, workspaceId);
      const ids = connections.map(({ connection }) => connection.id);
      return { connections, rows: await read(tx, ids) };
    });
  }

  /** The workspace's readable connections that have been read, with how the last read went, in `connectionPrecedence` order. */
  private async readConnections(
    executor: DatabaseExecutor,
    workspaceId: string,
  ) {
    return executor
      .select({
        connection: connectionTable,
        sync: objectiveSyncTable,
        site: connectionJiraCredentialTable.site,
      })
      .from(connectionTable)
      .innerJoin(
        objectiveSyncTable,
        eq(objectiveSyncTable.connectionId, connectionTable.id),
      )
      .leftJoin(
        connectionJiraCredentialTable,
        eq(connectionJiraCredentialTable.connectionId, connectionTable.id),
      )
      .where(
        and(eq(connectionTable.workspaceId, workspaceId), readableConnection),
      )
      .orderBy(...connectionPrecedence);
  }

  private async placementRowsWithin(
    executor: DatabaseExecutor,
    within: string[],
  ) {
    const initiatives = await executor
      .select()
      .from(objectiveInitiativeTable)
      .where(inArray(objectiveInitiativeTable.connectionId, within))
      .orderBy(asc(objectiveInitiativeTable.nodeId));
    const epics = await executor
      .select()
      .from(objectiveEpicTable)
      .where(inArray(objectiveEpicTable.connectionId, within))
      .orderBy(asc(objectiveEpicTable.nodeId));
    const placements = await executor
      .select()
      .from(objectivePlacementTable)
      .where(inArray(objectivePlacementTable.connectionId, within));
    return { initiatives, epics, placements };
  }

  private async rowsWithin(executor: DatabaseExecutor, within: string[]) {
    const placementRows = await this.placementRowsWithin(executor, within);
    const tickets = await executor
      .select()
      .from(objectiveTicketTable)
      .where(inArray(objectiveTicketTable.connectionId, within))
      .orderBy(
        asc(objectiveTicketTable.epicNodeId),
        asc(objectiveTicketTable.position),
      );
    const activity = await executor
      .select()
      .from(objectiveActivityTable)
      .where(inArray(objectiveActivityTable.connectionId, within));
    const sandboxMarks = await executor
      .select({
        connectionId: objectiveDetailTable.connectionId,
        nodeId: objectiveDetailTable.nodeId,
        sandbox: objectiveDetailTable.sandbox,
      })
      .from(objectiveDetailTable)
      .where(
        and(
          inArray(objectiveDetailTable.connectionId, within),
          isNotNull(objectiveDetailTable.sandbox),
        ),
      );
    return { ...placementRows, tickets, activity, sandboxMarks };
  }
}
