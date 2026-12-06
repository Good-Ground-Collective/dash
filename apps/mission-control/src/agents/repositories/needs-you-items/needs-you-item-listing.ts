import { and, desc, eq, inArray, isNull, or, type SQL } from 'drizzle-orm';

import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { agentNeedsYouKinds } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import { NeedsYouItemAsks } from '#src/agents/repositories/needs-you-item-asks/needs-you-item-asks.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import { NeedsYouItemSessions } from '#src/agents/repositories/needs-you-items/needs-you-item-sessions.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** The most open items of one group a person is answered. */
const openItemLimit = 100;

/** The open items a person is shown. */
export class NeedsYouItemListing {
  /** The 100 newest open items that are not lost agents, and separately the 100 newest lost agents, newest first together: every agent item, and only `userId`'s own major break and mention items. Lost agents are limited on their own so a flood of them, which Needs you does not show, can't push a question, a major break or a mention out of the list. */
  static async openFor(props: {
    executor: DatabaseExecutor;
    userId: string;
    thumbnailOrigin: string | null;
  }): Promise<NeedsYouItem[]> {
    const { executor } = props;
    const [attention, lost] = await Promise.all([
      NeedsYouItemListing.newestOpen({
        executor,
        userId: props.userId,
        kind: inArray(needsYouItemTable.kind, [
          'needs_input',
          'major_break',
          'mention',
        ]),
      }),
      NeedsYouItemListing.newestOpen({
        executor,
        userId: props.userId,
        kind: eq(needsYouItemTable.kind, 'stopped_responding'),
      }),
    ]);
    const rows = [...attention, ...lost].toSorted(
      (a, b) =>
        b.openedAt.getTime() - a.openedAt.getTime() || b.id.localeCompare(a.id),
    );

    const agentItems = await NeedsYouItemAsks.attach({
      executor,
      thumbnailOrigin: props.thumbnailOrigin,
      items: await NeedsYouItemSessions.itemsOf({
        executor,
        rows: rows.filter(({ kind }) => NeedsYouItemRows.isAgentKind(kind)),
      }),
    });
    const agentItemsById = new Map(agentItems.map((item) => [item.id, item]));

    return rows.flatMap((row): NeedsYouItem[] => {
      if (row.kind === 'major_break') {
        return [NeedsYouItemRows.majorBreakItem(row)];
      }
      if (row.kind === 'mention') {
        return [NeedsYouItemRows.mentionItem(row)];
      }
      const item = agentItemsById.get(row.id);
      return item === undefined ? [] : [item];
    });
  }

  private static newestOpen(props: {
    executor: DatabaseExecutor;
    userId: string;
    kind: SQL;
  }) {
    return props.executor
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          isNull(needsYouItemTable.resolvedAt),
          props.kind,
          or(
            inArray(needsYouItemTable.kind, agentNeedsYouKinds),
            eq(needsYouItemTable.ownerUserId, props.userId),
          ),
        ),
      )
      .orderBy(desc(needsYouItemTable.openedAt), desc(needsYouItemTable.id))
      .limit(openItemLimit);
  }
}
