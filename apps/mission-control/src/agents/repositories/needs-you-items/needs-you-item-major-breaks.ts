import { and, desc, eq, inArray, sql } from 'drizzle-orm';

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
  /** The connection's workspace, which the items belong to. */
  workspaceId: string;
  broken: readonly BrokenWorkflow[];
  isOver: (workflow: WatchedWorkflow) => boolean;
  /** A workflow with no failing run since this moment is over: nothing is left to pass it. */
  idleBefore: Date;
}

/** What a replace did to a connection's open major breaks. */
export interface MajorBreakReplacement {
  opened: MajorBreakNeedsYouItem[];
  resolved: MajorBreakNeedsYouItem[];
}

/** The `major_break` rows: a watched workflow failing on its repository's default branch, held open once per connection, repository and workflow. */
export class NeedsYouItemMajorBreaks {
  /**
   * Opens an item for each broken workflow that has none open and has failed since
   * `idleBefore`, and resolves each open item of the connection that `isOver` says is over,
   * or whose workflow has no failing run since `idleBefore`. Its last failing run is the latest
   * of the item's opening, the last failing run kept on the item and the failing run of this
   * read. A newer failing run advances the kept one, so a read that shows no failing run (the
   * newest run is still going, or was skipped) does not forget the earlier ones. A broken
   * workflow that already has an open item keeps it as it is, so the item stays the failing
   * run that opened it.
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

    const recentlyBroken = props.broken.filter(
      ({ ranAt }) => ranAt >= props.idleBefore,
    );
    const opened: MajorBreakNeedsYouItem[] = [];
    for (const workflow of recentlyBroken) {
      const row = await NeedsYouItemMajorBreaks.insert({ ...props, workflow });
      if (row !== undefined) opened.push(NeedsYouItemRows.majorBreakItem(row));
    }

    const stillBroken = new Set(
      recentlyBroken.map((workflow) => NeedsYouItemMajorBreaks.keyOf(workflow)),
    );
    const lastRuns = new Map(
      props.broken.map((workflow) => [
        NeedsYouItemMajorBreaks.keyOf(workflow),
        workflow.ranAt,
      ]),
    );
    await NeedsYouItemMajorBreaks.advanceLastRuns({
      executor,
      open,
      lastRuns,
    });
    const resolved = await NeedsYouItemMajorBreaks.resolveOver({
      executor,
      over: open.filter((item) =>
        NeedsYouItemMajorBreaks.isOver({
          ...props,
          item,
          lastRuns,
          stillBroken,
        }),
      ),
    });

    return { opened, resolved };
  }

  /** The person's open major breaks of the connection, newest first. */
  static async openFor(props: {
    executor: DatabaseExecutor;
    userId: string;
    connectionId: string;
  }): Promise<MajorBreakNeedsYouItem[]> {
    const rows = await props.executor
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          openMajorBreakItem,
          eq(needsYouItemTable.ownerUserId, props.userId),
          eq(needsYouItemTable.connectionId, props.connectionId),
        ),
      )
      .orderBy(desc(needsYouItemTable.openedAt), desc(needsYouItemTable.id));
    return rows.map((row) => NeedsYouItemRows.majorBreakItem(row));
  }

  private static async insert(props: {
    executor: DatabaseExecutor;
    userId: string;
    connectionId: string;
    workspaceId: string;
    workflow: BrokenWorkflow;
  }) {
    const [row] = await props.executor
      .insert(needsYouItemTable)
      .values({
        kind: 'major_break',
        workspaceId: props.workspaceId,
        ownerUserId: props.userId,
        connectionId: props.connectionId,
        breakRepository: props.workflow.repository,
        breakWorkflow: props.workflow.workflow,
        breakBranch: props.workflow.branch,
        breakRunNumber: props.workflow.runNumber,
        breakRunUrl: props.workflow.runUrl,
        breakLastRunAt: props.workflow.ranAt,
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

  private static isOver(
    props: Pick<MajorBreakRead, 'isOver' | 'idleBefore'> & {
      item: typeof needsYouItemTable.$inferSelect;
      lastRuns: ReadonlyMap<string, Date>;
      stillBroken: ReadonlySet<string>;
    },
  ): boolean {
    const { item } = props;
    if (item.breakRepository === null || item.breakWorkflow === null) {
      return false;
    }

    const workflow = {
      repository: item.breakRepository,
      workflow: item.breakWorkflow,
    };
    const key = NeedsYouItemMajorBreaks.keyOf(workflow);
    const lastRun = Math.max(
      item.openedAt.getTime(),
      item.breakLastRunAt?.getTime() ?? 0,
      props.lastRuns.get(key)?.getTime() ?? 0,
    );
    return (
      lastRun < props.idleBefore.getTime() ||
      (!props.stillBroken.has(key) && props.isOver(workflow))
    );
  }

  private static async advanceLastRuns(props: {
    executor: DatabaseExecutor;
    open: readonly (typeof needsYouItemTable.$inferSelect)[];
    lastRuns: ReadonlyMap<string, Date>;
  }): Promise<void> {
    for (const item of props.open) {
      if (item.breakRepository === null || item.breakWorkflow === null)
        continue;

      const lastRun = props.lastRuns.get(
        NeedsYouItemMajorBreaks.keyOf({
          repository: item.breakRepository,
          workflow: item.breakWorkflow,
        }),
      );
      const kept = Math.max(
        item.openedAt.getTime(),
        item.breakLastRunAt?.getTime() ?? 0,
      );
      if (lastRun === undefined || lastRun.getTime() <= kept) continue;

      await props.executor
        .update(needsYouItemTable)
        .set({ breakLastRunAt: lastRun })
        .where(eq(needsYouItemTable.id, item.id));
    }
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
