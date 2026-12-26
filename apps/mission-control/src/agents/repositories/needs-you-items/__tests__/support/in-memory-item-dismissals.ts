import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import {
  type DismissalOutcome,
  type DismissedRequestScope,
  NeedsYouItemDismissals,
} from '#src/agents/repositories/needs-you-item-dismissals/needs-you-item-dismissals.ts';
import {
  InMemoryItemAsks,
  type ItemAskLookup,
} from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-asks.ts';

/** The items people cleared from their own Needs you, in memory. */
export class InMemoryItemDismissals {
  private readonly keys = new Set<string>();

  /** How many clearings are recorded. */
  get count(): number {
    return this.keys.size;
  }

  /** Records that `userId` cleared the item, and answers whether that is new. */
  add(props: { id: string; userId: string }): boolean {
    const key = `${props.userId}:${props.id}`;
    const fresh = !this.keys.has(key);
    this.keys.add(key);
    return fresh;
  }

  /** Records each person's clearing as `add` does, and answers `recorded` or `already`, or `asked` with nothing recorded when an open mailbox question in `asks` is linked to the item. */
  async record(
    props: { id: string; userIds: readonly string[] },
    asks: ItemAskLookup | undefined,
  ): Promise<DismissalOutcome> {
    if (await InMemoryItemAsks.hasOpen(asks, props.id)) {
      return 'asked';
    }
    const added = props.userIds.map((userId) =>
      this.add({ id: props.id, userId }),
    );
    return added.includes(true) ? 'recorded' : 'already';
  }

  has(props: { id: string; userId: string }): boolean {
    return this.keys.has(`${props.userId}:${props.id}`);
  }

  /** The ids of the open requests among `items` that `scope` says a different question supersedes, leaving those an open mailbox question in `asks` holds. */
  async supersedable(
    scope: DismissedRequestScope,
    items: readonly NeedsYouItem[],
    asks: ItemAskLookup | undefined,
  ): Promise<Set<string>> {
    const asked = await InMemoryItemAsks.openAmong(
      asks,
      items.map(({ id }) => id),
    );
    return new Set(
      items
        .filter(
          (item) =>
            item.kind === 'needs_input' &&
            item.reportedBy === scope.reportedBy &&
            item.sessionId === scope.sessionId &&
            item.agentId === scope.agentId &&
            !asked.has(item.id) &&
            this.has({ id: item.id, userId: scope.userId }) &&
            !NeedsYouItemDismissals.sameQuestion(item.question, scope.question),
        )
        .map(({ id }) => id),
    );
  }

  /** The ids of the open `items` `userId` cleared that an open mailbox question in `asks` is still linked to, which stay listed to them. */
  async stillAsked(props: {
    userId: string;
    items: readonly { id: string; resolvedAt: string | null }[];
    asks: ItemAskLookup | undefined;
  }): Promise<Set<string>> {
    const cleared = props.items.filter(
      ({ id, resolvedAt }) =>
        resolvedAt === null && this.has({ id, userId: props.userId }),
    );
    const asking = await Promise.all(
      cleared.map(async ({ id }) => ({
        id,
        asked: await InMemoryItemAsks.hasOpen(props.asks, id),
      })),
    );
    return new Set(asking.filter(({ asked }) => asked).map(({ id }) => id));
  }
}
