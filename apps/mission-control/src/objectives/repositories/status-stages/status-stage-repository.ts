import {
  OverriddenStageMapping,
  type WorkItemStage,
} from '@dash/integrations-core';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import { FixedStageMapping } from '#src/objectives/definitions/fixed-stage-mapping/fixed-stage-mapping.ts';
import { StatusStageRestaging } from '#src/objectives/repositories/status-stages/status-stage-restaging.ts';
import { StatusScopes } from '#src/objectives/definitions/status-scopes/status-scopes.ts';
import type {
  SeenStatus,
  StatusStageList,
  StatusStageOverride,
  StatusStageTarget,
} from '#src/objectives/contracts/status-stages.ts';
import {
  objectiveInitiativeTable,
  objectiveSyncTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import { trackerStatusStageTable } from '#src/objectives/repositories/status-stages/status-stages-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { Transaction } from '#src/platform/services/replaced-rows/replaced-rows.ts';

export interface StatusStageRepository {
  /** Remembers the statuses a read found, with the stage the default rules gave each. A status already known keeps the stage its owner chose. Inside `transaction` when one is given. */
  recordSeen(props: {
    connectionId: string;
    statuses: readonly SeenStatus[];
    transaction?: Transaction | undefined;
  }): Promise<void>;
  /** The stages the connection’s owner chose, read inside `transaction` when one is given. */
  overridesOf(props: {
    connectionId: string;
    transaction?: Transaction | undefined;
  }): Promise<StatusStageOverride[]>;
  /** Every status of the person’s Jira sites and GitHub Projects, grouped by site or Project. */
  listFor(props: { userId: string }): Promise<StatusStageList[]>;
  /**
   * Chooses `stage` for the status, or clears the choice when `stage` is null, and re-stages
   * the stored objectives that carry it, once any read of the connection that is storing has
   * finished. False when the status is not one of the person’s.
   */
  setOverride(
    props: StatusStageTarget & {
      userId: string;
      stage: WorkItemStage | null;
    },
  ): Promise<boolean>;
}

export class DrizzleStatusStageRepository implements StatusStageRepository {
  private readonly database: Database;

  constructor(props: { database: Database }) {
    this.database = props.database;
  }

  async recordSeen(props: {
    connectionId: string;
    statuses: readonly SeenStatus[];
    transaction?: Transaction | undefined;
  }): Promise<void> {
    if (props.statuses.length === 0) {
      return;
    }
    await (props.transaction ?? this.database.orm)
      .insert(trackerStatusStageTable)
      .values(
        props.statuses.map((status) => ({
          connectionId: props.connectionId,
          ...status,
        })),
      )
      .onConflictDoUpdate({
        target: [
          trackerStatusStageTable.connectionId,
          trackerStatusStageTable.scopeNodeId,
          trackerStatusStageTable.statusName,
        ],
        set: { defaultStage: sql`excluded.default_stage` },
      });
  }

  async overridesOf(props: {
    connectionId: string;
    transaction?: Transaction | undefined;
  }): Promise<StatusStageOverride[]> {
    const rows = await (props.transaction ?? this.database.orm)
      .select({
        scopeNodeId: trackerStatusStageTable.scopeNodeId,
        statusName: trackerStatusStageTable.statusName,
        overrideStage: trackerStatusStageTable.overrideStage,
      })
      .from(trackerStatusStageTable)
      .where(
        and(
          eq(trackerStatusStageTable.connectionId, props.connectionId),
          isNotNull(trackerStatusStageTable.overrideStage),
        ),
      );
    return rows.flatMap(({ overrideStage, ...row }) =>
      overrideStage === null ? [] : [{ ...row, stage: overrideStage }],
    );
  }

  async listFor(props: { userId: string }): Promise<StatusStageList[]> {
    const lists = new Map<string, StatusStageList>();

    for (const row of await this.statusRows(props)) {
      const title = StatusScopes.isSiteWide(row.provider)
        ? (row.site ?? row.account)
        : row.projectTitle;
      if (title === null) {
        continue;
      }

      const key = `${row.connectionId}:${row.scopeNodeId}`;
      const list = lists.get(key) ?? {
        connectionId: row.connectionId,
        provider: row.provider,
        scopeNodeId: row.scopeNodeId,
        title,
        account: row.account,
        statuses: [],
      };

      list.statuses.push({
        statusName: row.statusName,
        defaultStage: row.defaultStage,
        overrideStage: row.overrideStage,
      });
      lists.set(key, list);
    }

    return [...lists.values()];
  }

  async setOverride(
    props: StatusStageTarget & {
      userId: string;
      stage: WorkItemStage | null;
    },
  ): Promise<boolean> {
    const isStatus = and(
      eq(trackerStatusStageTable.connectionId, props.connectionId),
      eq(trackerStatusStageTable.scopeNodeId, props.scopeNodeId),
      eq(trackerStatusStageTable.statusName, props.statusName),
    );
    return this.database.orm.transaction(async (transaction) => {
      if (!(await this.lockOwned({ transaction, ...props }))) {
        return false;
      }

      const [status] = await transaction
        .select({
          provider: connectionTable.provider,
          defaultStage: trackerStatusStageTable.defaultStage,
        })
        .from(trackerStatusStageTable)
        .innerJoin(
          connectionTable,
          eq(connectionTable.id, trackerStatusStageTable.connectionId),
        )
        .where(isStatus)
        .for('update', { of: trackerStatusStageTable });
      if (status === undefined) {
        return false;
      }

      await transaction
        .update(trackerStatusStageTable)
        .set({ overrideStage: props.stage })
        .where(isStatus);
      await StatusStageRestaging.restage({
        transaction,
        target: props,
        provider: status.provider,
        stage: new OverriddenStageMapping({
          overrides:
            props.stage === null
              ? new Map()
              : new Map([[props.statusName, props.stage]]),
          fallback: new FixedStageMapping({ stage: status.defaultStage }),
        }).stageOf({ name: props.statusName, category: null }),
      });
      return true;
    });
  }

  /** Locks the connection's stored read, so a read in flight finishes storing first. False when the connection is not the person’s. */
  private async lockOwned(props: {
    transaction: Transaction;
    connectionId: string;
    userId: string;
  }): Promise<boolean> {
    const { transaction, connectionId } = props;
    const [owned] = await transaction
      .select({ id: connectionTable.id })
      .from(connectionTable)
      .where(
        and(
          eq(connectionTable.id, connectionId),
          eq(connectionTable.connectedBy, props.userId),
        ),
      );
    if (owned === undefined) {
      return false;
    }

    await transaction
      .insert(objectiveSyncTable)
      .values({ connectionId, lastAttemptedAt: new Date() })
      .onConflictDoNothing();
    await transaction
      .select({ connectionId: objectiveSyncTable.connectionId })
      .from(objectiveSyncTable)
      .where(eq(objectiveSyncTable.connectionId, connectionId))
      .for('update');
    return true;
  }

  /** The person’s statuses with the connection and Project each belongs to, in the order Settings lists them. */
  private async statusRows(props: { userId: string }) {
    return this.database.orm
      .select({
        connectionId: connectionTable.id,
        provider: connectionTable.provider,
        account: connectionTable.accountLogin,
        site: connectionJiraCredentialTable.site,
        projectTitle: objectiveInitiativeTable.title,
        scopeNodeId: trackerStatusStageTable.scopeNodeId,
        statusName: trackerStatusStageTable.statusName,
        defaultStage: trackerStatusStageTable.defaultStage,
        overrideStage: trackerStatusStageTable.overrideStage,
      })
      .from(trackerStatusStageTable)
      .innerJoin(
        connectionTable,
        eq(connectionTable.id, trackerStatusStageTable.connectionId),
      )
      .leftJoin(
        connectionJiraCredentialTable,
        eq(connectionJiraCredentialTable.connectionId, connectionTable.id),
      )
      .leftJoin(
        objectiveInitiativeTable,
        and(
          eq(
            objectiveInitiativeTable.connectionId,
            trackerStatusStageTable.connectionId,
          ),
          eq(
            objectiveInitiativeTable.nodeId,
            trackerStatusStageTable.scopeNodeId,
          ),
        ),
      )
      .where(eq(connectionTable.connectedBy, props.userId))
      .orderBy(
        asc(connectionTable.provider),
        asc(connectionTable.accountLogin),
        asc(sql`coalesce(${objectiveInitiativeTable.title}, '')`),
        asc(trackerStatusStageTable.scopeNodeId),
        asc(trackerStatusStageTable.statusName),
      );
  }
}
