import { and, count, desc, eq, gte, isNull, or } from 'drizzle-orm';

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouResolvedReason } from '#src/agents/definitions/needs-you-resolved-reason/needs-you-resolved-reason.ts';
import { NeedsYouItemSessions } from '#src/agents/repositories/needs-you-items/needs-you-item-sessions.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** The most agent questions one read answers. */
const questionLimit = 200;

/** An agent question and why it closed, or `null` while it is open or when it closed before Dash recorded why. */
export interface AgentQuestionRecord {
  item: AgentNeedsYouItem;
  resolvedReason: NeedsYouResolvedReason | null;
}

/** How many items of kinds Needs you no longer raises were opened. */
export interface RetiredItemCounts {
  lostAgents: number;
  jiraDue: number;
}

/** What Needs you held and why, read for the page that explains an empty Needs you. */
export class NeedsYouItemDiagnostics {
  /** Every agent question of the workspace opened since `since` or still open, newest first, at most 200, as Needs you lists agent items: for everyone in it. */
  static async questionsSince(props: {
    executor: DatabaseExecutor;
    workspaceId: string;
    since: Date;
  }): Promise<AgentQuestionRecord[]> {
    const rows = await props.executor
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          eq(needsYouItemTable.workspaceId, props.workspaceId),
          eq(needsYouItemTable.kind, 'needs_input'),
          or(
            gte(needsYouItemTable.openedAt, props.since),
            isNull(needsYouItemTable.resolvedAt),
          ),
        ),
      )
      .orderBy(desc(needsYouItemTable.openedAt), desc(needsYouItemTable.id))
      .limit(questionLimit);
    const items = await NeedsYouItemSessions.itemsOf({
      executor: props.executor,
      rows,
    });
    const itemsById = new Map(items.map((item) => [item.id, item]));

    return rows.flatMap((row) => {
      const item = itemsById.get(row.id);
      return item === undefined
        ? []
        : [{ item, resolvedReason: row.resolvedReason }];
    });
  }

  /** The workspace's lost agents opened since `since`, which Needs you lists for everyone in it, and the person's own Jira due issues there opened since then. */
  static async retiredSince(props: {
    executor: DatabaseExecutor;
    userId: string;
    workspaceId: string;
    since: Date;
  }): Promise<RetiredItemCounts> {
    const [[lost], [due]] = await Promise.all([
      props.executor
        .select({ total: count() })
        .from(needsYouItemTable)
        .where(
          and(
            eq(needsYouItemTable.workspaceId, props.workspaceId),
            eq(needsYouItemTable.kind, 'stopped_responding'),
            gte(needsYouItemTable.openedAt, props.since),
          ),
        ),
      props.executor
        .select({ total: count() })
        .from(needsYouItemTable)
        .where(
          and(
            eq(needsYouItemTable.workspaceId, props.workspaceId),
            eq(needsYouItemTable.kind, 'jira_due_issue'),
            eq(needsYouItemTable.ownerUserId, props.userId),
            gte(needsYouItemTable.openedAt, props.since),
          ),
        ),
    ]);
    return { lostAgents: lost?.total ?? 0, jiraDue: due?.total ?? 0 };
  }
}
