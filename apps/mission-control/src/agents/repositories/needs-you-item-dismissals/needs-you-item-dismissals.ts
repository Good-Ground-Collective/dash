import { needsYouItemDismissalTable } from '#src/agents/repositories/needs-you-item-dismissals/needs-you-item-dismissal-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Clearing an item from one person's Needs you. */
export class NeedsYouItemDismissals {
  /** Records that `userId` cleared the item, and answers whether that is new. */
  static async record(props: {
    executor: DatabaseExecutor;
    id: string;
    userId: string;
  }): Promise<boolean> {
    const rows = await props.executor
      .insert(needsYouItemDismissalTable)
      .values({ userId: props.userId, itemId: props.id })
      .onConflictDoNothing()
      .returning({ itemId: needsYouItemDismissalTable.itemId });
    return rows.length > 0;
  }
}
