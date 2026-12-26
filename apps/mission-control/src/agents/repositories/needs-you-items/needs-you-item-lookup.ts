import { and, eq } from 'drizzle-orm';

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemResolving } from '#src/agents/repositories/needs-you-items/needs-you-item-resolving.ts';
import { NeedsYouItemSessions } from '#src/agents/repositories/needs-you-items/needs-you-item-sessions.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Looking up one agent item, for callers that need nothing else of the Needs you repository. */
export interface AgentItemFinder {
  /** The agent item of `workspaceId` with this id, open or resolved, or `null` when there is none, it is not an agent item or it belongs to another workspace. */
  findAgentItem(props: {
    id: string;
    workspaceId: string;
  }): Promise<AgentNeedsYouItem | null>;
}

/** Finding Needs you items by their id. */
export class NeedsYouItemLookup {
  /** The agent item of `workspaceId` with this id, open or resolved, or `null` when there is none, it is not an agent item or it belongs to another workspace. */
  static async agentItem(props: {
    executor: DatabaseExecutor;
    id: string;
    workspaceId: string;
  }): Promise<AgentNeedsYouItem | null> {
    const rows = await props.executor
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          NeedsYouItemResolving.agentItem(props),
          eq(needsYouItemTable.workspaceId, props.workspaceId),
        ),
      );
    const [item] = await NeedsYouItemSessions.itemsOf({
      executor: props.executor,
      rows,
    });
    return item ?? null;
  }
}
