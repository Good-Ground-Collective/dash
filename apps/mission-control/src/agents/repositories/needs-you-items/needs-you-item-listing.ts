import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';

import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { agentNeedsYouKinds } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import { NeedsYouItemSessions } from '#src/agents/repositories/needs-you-items/needs-you-item-sessions.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** The most open items a person is answered. */
const openItemLimit = 100;

/** The open items a person is shown. */
export class NeedsYouItemListing {
  /** The 100 newest open items, newest first: every agent item, and only `userId`'s own objective, Jira and major break items. */
  static async openFor(props: {
    executor: DatabaseExecutor;
    userId: string;
  }): Promise<NeedsYouItem[]> {
    const { executor } = props;
    const rows = await executor
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          isNull(needsYouItemTable.resolvedAt),
          or(
            inArray(needsYouItemTable.kind, agentNeedsYouKinds),
            eq(needsYouItemTable.ownerUserId, props.userId),
          ),
        ),
      )
      .orderBy(desc(needsYouItemTable.openedAt), desc(needsYouItemTable.id))
      .limit(openItemLimit);

    const agentItems = await NeedsYouItemSessions.itemsOf({
      executor,
      rows: rows.filter(({ kind }) => NeedsYouItemRows.isAgentKind(kind)),
    });
    const agentItemsById = new Map(agentItems.map((item) => [item.id, item]));

    return rows.flatMap((row): NeedsYouItem[] => {
      if (row.kind === 'orphaned_objective') {
        return [NeedsYouItemRows.objectiveItem(row)];
      }
      if (row.kind === 'jira_due_issue') {
        return [NeedsYouItemRows.jiraDueItem(row)];
      }
      if (row.kind === 'major_break') {
        return [NeedsYouItemRows.majorBreakItem(row)];
      }
      const item = agentItemsById.get(row.id);
      return item === undefined ? [] : [item];
    });
  }
}
