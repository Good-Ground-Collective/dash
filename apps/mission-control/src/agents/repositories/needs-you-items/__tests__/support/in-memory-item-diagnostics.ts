import type {
  AgentNeedsYouItem,
  NeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import type { RetiredItemCounts } from '#src/agents/repositories/needs-you-items/needs-you-item-diagnostics.ts';

/** What the Drizzle diagnostics read from the items, read from a list. */
export class InMemoryItemDiagnostics {
  /** The `needs_input` items still open or opened since `since`, newest first. */
  static questionsSince(props: {
    items: NeedsYouItem[];
    since: Date;
  }): AgentNeedsYouItem[] {
    return props.items
      .flatMap((item) => (item.kind === 'needs_input' ? [item] : []))
      .filter(
        (item) =>
          item.resolvedAt === null ||
          new Date(item.openedAt).getTime() >= props.since.getTime(),
      )
      .toSorted((a, b) => b.openedAt.localeCompare(a.openedAt));
  }

  static retiredSince(props: {
    items: NeedsYouItem[];
    since: Date;
  }): RetiredItemCounts {
    const lostAgents = props.items.filter(
      (item) =>
        item.kind === 'stopped_responding' &&
        new Date(item.openedAt).getTime() >= props.since.getTime(),
    );
    return { lostAgents: lostAgents.length, jiraDue: 0 };
  }
}
