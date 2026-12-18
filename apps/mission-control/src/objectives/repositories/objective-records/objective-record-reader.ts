import type { ProviderId } from '@dash/integrations-core';
import { and, asc, eq, inArray, or, type SQL, sql } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import { connectionProjectsTokenTable } from '#src/connections/repositories/projects-tokens/projects-tokens-table.ts';
import type {
  DetailRecord,
  ObjectiveRecords,
  ObjectiveSyncTarget,
} from '#src/objectives/contracts/objective-records.ts';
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
import { ObjectiveRecordRows } from '#src/objectives/repositories/objective-records/objective-record-rows.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/**
 * The connections Dash reads objectives from: an installation's of the provider's app, for an
 * organisation whose Projects the app can read and a personal account that holds a Projects
 * token (GitHub doesn't let its apps read Projects a personal account owns), and a Jira site a
 * person stored credentials for.
 */
const readableConnection = or(
  and(
    eq(connectionTable.kind, 'owned'),
    or(
      eq(connectionTable.accountKind, 'organization'),
      and(
        eq(connectionTable.accountKind, 'user'),
        sql`exists (select 1 from ${connectionProjectsTokenTable} where ${connectionProjectsTokenTable.connectionId} = ${connectionTable.id})`,
      ),
    ),
  ),
  and(
    eq(connectionTable.kind, 'guest'),
    eq(connectionTable.provider, 'jira'),
    sql`exists (select 1 from ${connectionJiraCredentialTable} where ${connectionJiraCredentialTable.connectionId} = ${connectionTable.id})`,
  ),
);

/** What `recordsFor` returns of an objective's records: everything but the descriptions and Engineers, which `detailFor` reads one objective at a time. */
export type StoredObjectiveRecords = Omit<ObjectiveRecords, 'details'>;

/** The epics, initiatives and placements of one readable connection Dash has tried to read, with no tickets or activity. */
export interface ConnectionPlacements {
  connectionId: string;
  records: Pick<StoredObjectiveRecords, 'initiatives' | 'epics' | 'placements'>;
}

/** A connection a person made whose tracker Dash has tried to read, how that went, and what the last good read found. */
export interface ConnectionObjectives {
  connectionId: string;
  provider: ProviderId;
  accountLogin: string;
  /** The Jira site the connection reads, or null for a tracker with no site. */
  site: string | null;
  lastSyncedAt: string | null;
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
    connectedBy?: string;
    limit: number;
  }): Promise<ObjectiveSyncTarget[]>;
  /** Every readable connection `connectedBy` made that has been read for objectives, with its stored records. The records carry no `details`; `detailFor` reads one objective's. */
  recordsFor(props: { connectedBy: string }): Promise<ConnectionObjectives[]>;
  /** The epics, initiatives and placements of every readable connection `connectedBy` made that has been read for objectives, which is what `recordsFor` holds of them without the tickets and activity. */
  placementsFor(props: {
    connectedBy: string;
  }): Promise<ConnectionPlacements[]>;
  /** The description and Engineer stored for the initiative or epic `nodeId`, if a readable connection `connectedBy` made has it. Null otherwise. */
  detailFor(props: {
    connectedBy: string;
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
    connectedBy?: string;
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
    if (props.connectedBy !== undefined) {
      filters.push(eq(connectionTable.connectedBy, props.connectedBy));
    }

    const rows = await this.database.orm
      .select({ connection: connectionTable, sync: objectiveSyncTable })
      .from(connectionTable)
      .leftJoin(
        objectiveSyncTable,
        eq(objectiveSyncTable.connectionId, connectionTable.id),
      )
      .where(and(...filters))
      .orderBy(sql`${objectiveSyncTable.lastAttemptedAt} asc nulls first`)
      .limit(props.limit);
    return rows.map(({ connection, sync }) => ({
      connectionId: connection.id,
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
    connectedBy: string;
  }): Promise<ConnectionObjectives[]> {
    const connections = await this.database.orm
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
        and(
          eq(connectionTable.connectedBy, props.connectedBy),
          readableConnection,
        ),
      )
      .orderBy(asc(connectionTable.accountLogin));
    if (connections.length === 0) {
      return [];
    }
    const rows = await this.rowsWithin(
      connections.map(({ connection }) => connection.id),
    );

    return connections.map(({ connection, sync, site }) => {
      const of = <T extends { connectionId: string }>(table: readonly T[]) =>
        table.filter((row) => row.connectionId === connection.id);
      return {
        connectionId: connection.id,
        provider: connection.provider,
        accountLogin: connection.accountLogin,
        site,
        lastSyncedAt: sync.lastSyncedAt?.toISOString() ?? null,
        lastError: sync.lastError,
        truncated: sync.truncated,
        droppedKeys: sync.droppedKeys,
        records: {
          initiatives: of(rows.initiatives).map(ObjectiveRecordRows.initiative),
          epics: of(rows.epics).map(ObjectiveRecordRows.epic),
          placements: of(rows.placements).map(ObjectiveRecordRows.placement),
          tickets: of(rows.tickets).map(ObjectiveRecordRows.ticket),
          activity: of(rows.activity).map(ObjectiveRecordRows.activity),
        },
      };
    });
  }

  async placementsFor(props: {
    connectedBy: string;
  }): Promise<ConnectionPlacements[]> {
    const orm = this.database.orm;
    const connections = await orm
      .select({ id: connectionTable.id })
      .from(connectionTable)
      .innerJoin(
        objectiveSyncTable,
        eq(objectiveSyncTable.connectionId, connectionTable.id),
      )
      .where(
        and(
          eq(connectionTable.connectedBy, props.connectedBy),
          readableConnection,
        ),
      )
      .orderBy(asc(connectionTable.accountLogin));
    if (connections.length === 0) {
      return [];
    }
    const within = connections.map(({ id }) => id);
    const [initiatives, epics, placements] = await Promise.all([
      orm
        .select()
        .from(objectiveInitiativeTable)
        .where(inArray(objectiveInitiativeTable.connectionId, within))
        .orderBy(asc(objectiveInitiativeTable.nodeId)),
      orm
        .select()
        .from(objectiveEpicTable)
        .where(inArray(objectiveEpicTable.connectionId, within))
        .orderBy(asc(objectiveEpicTable.nodeId)),
      orm
        .select()
        .from(objectivePlacementTable)
        .where(inArray(objectivePlacementTable.connectionId, within)),
    ]);

    return within.map((connectionId) => {
      const of = <T extends { connectionId: string }>(table: readonly T[]) =>
        table.filter((row) => row.connectionId === connectionId);
      return {
        connectionId,
        records: {
          initiatives: of(initiatives).map(ObjectiveRecordRows.initiative),
          epics: of(epics).map(ObjectiveRecordRows.epic),
          placements: of(placements).map(ObjectiveRecordRows.placement),
        },
      };
    });
  }

  async detailFor(props: {
    connectedBy: string;
    nodeId: string;
  }): Promise<DetailRecord | null> {
    const [row] = await this.database.orm
      .select({ detail: objectiveDetailTable })
      .from(objectiveDetailTable)
      .innerJoin(
        connectionTable,
        eq(connectionTable.id, objectiveDetailTable.connectionId),
      )
      .where(
        and(
          eq(connectionTable.connectedBy, props.connectedBy),
          readableConnection,
          eq(objectiveDetailTable.nodeId, props.nodeId),
        ),
      )
      .orderBy(asc(connectionTable.accountLogin))
      .limit(1);
    return row === undefined ? null : ObjectiveDetailRows.record(row.detail);
  }

  private async rowsWithin(ids: readonly string[]) {
    const orm = this.database.orm;
    const within = [...ids];
    const [initiatives, epics, placements, tickets, activity] =
      await Promise.all([
        orm
          .select()
          .from(objectiveInitiativeTable)
          .where(inArray(objectiveInitiativeTable.connectionId, within))
          .orderBy(asc(objectiveInitiativeTable.nodeId)),
        orm
          .select()
          .from(objectiveEpicTable)
          .where(inArray(objectiveEpicTable.connectionId, within))
          .orderBy(asc(objectiveEpicTable.nodeId)),
        orm
          .select()
          .from(objectivePlacementTable)
          .where(inArray(objectivePlacementTable.connectionId, within)),
        orm
          .select()
          .from(objectiveTicketTable)
          .where(inArray(objectiveTicketTable.connectionId, within))
          .orderBy(
            asc(objectiveTicketTable.epicNodeId),
            asc(objectiveTicketTable.position),
          ),
        orm
          .select()
          .from(objectiveActivityTable)
          .where(inArray(objectiveActivityTable.connectionId, within)),
      ]);
    return { initiatives, epics, placements, tickets, activity };
  }
}
