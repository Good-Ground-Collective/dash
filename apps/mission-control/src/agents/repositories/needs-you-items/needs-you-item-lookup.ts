import { and, eq, inArray } from 'drizzle-orm';

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { agentNeedsYouKinds } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import { NeedsYouItemSessions } from '#src/agents/repositories/needs-you-items/needs-you-item-sessions.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Finding Needs you items by their id. */
export class NeedsYouItemLookup {
  /** The agent item with this id, open or resolved, or `null` when there is none or it is not an agent item, or when `workspaceId` is named and the item belongs to another workspace. */
  static async agentItem(props: {
    executor: DatabaseExecutor;
    id: string;
    workspaceId?: string | undefined;
  }): Promise<AgentNeedsYouItem | null> {
    const rows = await props.executor
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          eq(needsYouItemTable.id, props.id),
          inArray(needsYouItemTable.kind, agentNeedsYouKinds),
          props.workspaceId === undefined
            ? undefined
            : eq(needsYouItemTable.workspaceId, props.workspaceId),
        ),
      );
    const [item] = await NeedsYouItemSessions.itemsOf({
      executor: props.executor,
      rows,
    });
    return item ?? null;
  }
}
