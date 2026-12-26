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
  /** The agent item with this id in whichever workspace holds it, open or resolved, or `null` when there is none or it is not an agent item. Not scoped: the caller must have established by other means that the item is one the asker may act on. */
  findAgentItemInAnyWorkspace(props: {
    id: string;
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
    return NeedsYouItemLookup.first({
      executor: props.executor,
      matching: and(
        NeedsYouItemResolving.agentItem(props),
        eq(needsYouItemTable.workspaceId, props.workspaceId),
      ),
    });
  }

  /** The agent item with this id in whichever workspace holds it, open or resolved, or `null` when there is none or it is not an agent item. */
  static async agentItemInAnyWorkspace(props: {
    executor: DatabaseExecutor;
    id: string;
  }): Promise<AgentNeedsYouItem | null> {
    return NeedsYouItemLookup.first({
      executor: props.executor,
      matching: NeedsYouItemResolving.agentItem(props),
    });
  }

  private static async first(props: {
    executor: DatabaseExecutor;
    matching: ReturnType<typeof and>;
  }): Promise<AgentNeedsYouItem | null> {
    const rows = await props.executor
      .select()
      .from(needsYouItemTable)
      .where(props.matching);
    const [item] = await NeedsYouItemSessions.itemsOf({
      executor: props.executor,
      rows,
    });
    return item ?? null;
  }
}
