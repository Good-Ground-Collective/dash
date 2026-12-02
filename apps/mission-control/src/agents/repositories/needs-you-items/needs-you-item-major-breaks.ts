import { and, eq, inArray, sql } from 'drizzle-orm';

import type { MajorBreakNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import {
  needsYouItemTable,
  openMajorBreakItem,
} from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type {
  BrokenWorkflow,
  WatchedWorkflow,
} from '#src/github-feed/contracts/major-break.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** One read of a connection's broken workflows, and which open items it says are over. */
export interface MajorBreakRead {
  userId: string;
  connectionId: string;
  broken: readonly BrokenWorkflow[];
  isOver: (workflow: WatchedWorkflow) => boolean;
}

/** What a replace did to a connection's open major breaks. */
export interface MajorBreakReplacement {
  opened: MajorBreakNeedsYouItem[];
  resolved: MajorBreakNeedsYouItem[];
}

/** The `major_break` rows: a watched workflow failing on its repository's default branch, held open once per connection, repository and workflow. */
export class NeedsYouItemMajorBreaks {
  /**
   * Opens an item for each broken workflow that has none open, and resolves each open item of
   * the connection that `isOver` says is over. A broken workflow that already has an open item
   * keeps it as it is, so the item stays the failing run that opened it.
   */
  static async replace(
    props: MajorBreakRead & { executor: DatabaseExecutor },
  ): Promise<MajorBreakReplacement> {
    const { executor, connectionId } = props;
    const open = await executor
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          openMajorBreakItem,
          eq(needsYouItemTable.connectionId, connectionId),
        ),
      );

    const opened: MajorBreakNeedsYouItem[] = [];
    for (const workflow of props.broken) {
      const row = await NeedsYouItemMajorBreaks.insert({ ...props, workflow });
      if (row !== undefined) opened.push(NeedsYouItemRows.majorBreakItem(row));
    }

    const stillBroken = new Set(
      props.broken.map((workflow) => NeedsYouItemMajorBreaks.keyOf(workflow)),
    );
    const resolved = await NeedsYouItemMajorBreaks.resolveOver({
      executor,
      over: open.filter(
        ({ breakRepository, breakWorkflow }) =>
          breakRepository !== null &&
          breakWorkflow !== null &&
          !stillBroken.has(
            NeedsYouItemMajorBreaks.keyOf({
              repository: breakRepository,
              workflow: breakWorkflow,
            }),
          ) &&
          props.isOver({
            repository: breakRepository,
            workflow: breakWorkflow,
          }),
      ),
    });

    return { opened, resolved };
  }

  private static async insert(props: {
    executor: DatabaseExecutor;
    userId: string;
    connectionId: string;
    workflow: BrokenWorkflow;
  }) {
    const [row] = await props.executor
      .insert(needsYouItemTable)
      .values({
        kind: 'major_break',
        ownerUserId: props.userId,
        connectionId: props.connectionId,
        breakRepository: props.workflow.repository,
        breakWorkflow: props.workflow.workflow,
        breakBranch: props.workflow.branch,
        breakRunNumber: props.workflow.runNumber,
        breakRunUrl: props.workflow.runUrl,
      })
      .onConflictDoNothing({
        target: [
          needsYouItemTable.connectionId,
          needsYouItemTable.breakRepository,
          needsYouItemTable.breakWorkflow,
        ],
        where: openMajorBreakItem,
      })
      .returning();
    return row;
  }

  private static async resolveOver(props: {
    executor: DatabaseExecutor;
    over: readonly (typeof needsYouItemTable.$inferSelect)[];
  }): Promise<MajorBreakNeedsYouItem[]> {
    if (props.over.length === 0) return [];

    const rows = await props.executor
      .update(needsYouItemTable)
      .set({ resolvedAt: sql`now()` })
      .where(
        and(
          openMajorBreakItem,
          inArray(
            needsYouItemTable.id,
            props.over.map(({ id }) => id),
          ),
        ),
      )
      .returning();
    return rows.map((row) => NeedsYouItemRows.majorBreakItem(row));
  }

  private static keyOf(workflow: WatchedWorkflow): string {
    return `${workflow.repository}\u0000${workflow.workflow}`;
  }
}
