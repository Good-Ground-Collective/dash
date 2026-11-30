import { and, eq, sql } from 'drizzle-orm';

import type { ObjectiveNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import {
  needsYouItemTable,
  openObjectiveItem,
} from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** The `orphaned_objective` rows: an objective setting of a person that lost its node, held open once per person and node. */
export class NeedsYouItemObjectives {
  /** Opens the item unless that person's objective already has an open one, and answers `null` when it has. */
  static async open(props: {
    executor: DatabaseExecutor;
    userId: string;
    nodeId: string;
    title: string | null;
  }): Promise<ObjectiveNeedsYouItem | null> {
    const [row] = await props.executor
      .insert(needsYouItemTable)
      .values({
        kind: 'orphaned_objective',
        ownerUserId: props.userId,
        nodeId: props.nodeId,
        objectiveTitle: props.title,
      })
      .onConflictDoNothing({
        target: [needsYouItemTable.ownerUserId, needsYouItemTable.nodeId],
        where: openObjectiveItem,
      })
      .returning();
    return row === undefined ? null : NeedsYouItemRows.objectiveItem(row);
  }

  /** Resolves the person's open item for the node, and answers it, or nothing when it had none. */
  static async resolve(props: {
    executor: DatabaseExecutor;
    userId: string;
    nodeId: string;
  }): Promise<ObjectiveNeedsYouItem[]> {
    const rows = await props.executor
      .update(needsYouItemTable)
      .set({ resolvedAt: sql`now()` })
      .where(
        and(
          openObjectiveItem,
          eq(needsYouItemTable.ownerUserId, props.userId),
          eq(needsYouItemTable.nodeId, props.nodeId),
        ),
      )
      .returning();
    return rows.map((row) => NeedsYouItemRows.objectiveItem(row));
  }
}
