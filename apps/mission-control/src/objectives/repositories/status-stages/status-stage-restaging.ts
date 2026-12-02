import { type WorkItemStage } from '@dash/integrations-core';
import { and, eq, exists, lt, not, sql } from 'drizzle-orm';
import { type AnyPgColumn, alias } from 'drizzle-orm/pg-core';

import { StatusScopes } from '#src/objectives/definitions/status-scopes/status-scopes.ts';
import type { StatusStageTarget } from '#src/objectives/contracts/status-stages.ts';
import {
  objectiveEpicTable,
  objectiveInitiativeTable,
  objectivePlacementTable,
  objectiveTicketTable,
} from '#src/objectives/repositories/objective-records/objective-records-table.ts';
import type { Transaction } from '#src/platform/services/replaced-rows/replaced-rows.ts';

/** Moves the stored objectives that carry a status to the stage chosen for it. */
export class StatusStageRestaging {
  /** Moves the stored objectives that carry the status to `stage`, the rows `StatusScopedRecords` would restage on the next read: those of epics the Project owns as their first placement. */
  static async restage(props: {
    transaction: Transaction;
    target: StatusStageTarget;
    provider: string;
    stage: WorkItemStage;
  }): Promise<void> {
    if (StatusScopes.isSiteWide(props.provider)) {
      await StatusStageRestaging.restageSite(props);
    } else {
      await StatusStageRestaging.restageProject(props);
    }
  }

  private static async restageSite(props: {
    transaction: Transaction;
    target: StatusStageTarget;
    stage: WorkItemStage;
  }): Promise<void> {
    for (const table of [
      objectiveInitiativeTable,
      objectiveEpicTable,
      objectiveTicketTable,
    ]) {
      await props.transaction
        .update(table)
        .set({ stage: props.stage })
        .where(StatusStageRestaging.carryingStatus(table, props.target));
    }
  }

  private static async restageProject(props: {
    transaction: Transaction;
    target: StatusStageTarget;
    stage: WorkItemStage;
  }): Promise<void> {
    const { transaction, target, stage } = props;
    const ownedByProject = StatusStageRestaging.ownedByProject({
      transaction,
      target,
    });

    await transaction
      .update(objectiveEpicTable)
      .set({ stage })
      .where(
        and(
          StatusStageRestaging.carryingStatus(objectiveEpicTable, target),
          eq(objectiveEpicTable.state, 'open'),
          ownedByProject(objectiveEpicTable.nodeId),
        ),
      );

    await transaction
      .update(objectiveTicketTable)
      .set({ stage })
      .where(
        and(
          StatusStageRestaging.carryingStatus(objectiveTicketTable, target),
          eq(objectiveTicketTable.state, 'open'),
          ownedByProject(objectiveTicketTable.epicNodeId),
        ),
      );
  }

  private static carryingStatus(
    table: { connectionId: AnyPgColumn; statusName: AnyPgColumn },
    target: StatusStageTarget,
  ) {
    return and(
      eq(table.connectionId, target.connectionId),
      eq(table.statusName, target.statusName),
    );
  }

  /** Whether the epic's first placement is the Project, the rule `StatusScopedRecords` files its status by. */
  private static ownedByProject(props: {
    transaction: Transaction;
    target: StatusStageTarget;
  }) {
    const { transaction, target } = props;
    const earlier = alias(objectivePlacementTable, 'earlier_placement');
    return (epicNodeId: AnyPgColumn) =>
      exists(
        transaction
          .select({ placed: sql`1` })
          .from(objectivePlacementTable)
          .where(
            and(
              eq(objectivePlacementTable.connectionId, target.connectionId),
              eq(objectivePlacementTable.initiativeNodeId, target.scopeNodeId),
              eq(objectivePlacementTable.epicNodeId, epicNodeId),
              not(
                exists(
                  transaction
                    .select({ placed: sql`1` })
                    .from(earlier)
                    .where(
                      and(
                        eq(earlier.connectionId, target.connectionId),
                        eq(earlier.epicNodeId, epicNodeId),
                        lt(earlier.position, objectivePlacementTable.position),
                      ),
                    ),
                ),
              ),
            ),
          ),
      );
  }
}
