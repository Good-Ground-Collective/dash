import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { InMemoryItemDismissals } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-dismissals.ts';
import type { ItemAskLookup } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-asks.ts';
import { InMemoryItemLimits } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-limits.ts';

/** Which of one workspace's items a person is listed, as the Drizzle listing picks them. */
export class InMemoryItemListing {
  /** The open items among `items` that the person owns or that `isShared` says everyone sees, less those they dismissed with nothing still asked, under the Drizzle limits. */
  static async openFor(props: {
    items: NeedsYouItem[];
    userId: string;
    dismissals: InMemoryItemDismissals;
    asks: ItemAskLookup | undefined;
    isShared: (item: NeedsYouItem) => boolean;
    owns: readonly ((item: { id: string; userId: string }) => boolean)[];
  }): Promise<NeedsYouItem[]> {
    const { userId, items, asks } = props;
    const asked = await props.dismissals.stillAsked({ userId, items, asks });
    return InMemoryItemLimits.newestOfEachGroup(
      items.filter(
        (item) =>
          item.resolvedAt === null &&
          (!props.dismissals.has({ id: item.id, userId }) ||
            asked.has(item.id)) &&
          (props.isShared(item) ||
            props.owns.some((owns) => owns({ id: item.id, userId }))),
      ),
    );
  }
}
