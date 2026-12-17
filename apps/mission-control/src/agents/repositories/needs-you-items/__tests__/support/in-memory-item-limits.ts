import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';

/** The most open items of one group a person is answered. */
const openItemLimit = 100;

/** How the Drizzle listing limits the open items a person is shown. */
export class InMemoryItemLimits {
  /** The 100 newest of `items` that are neither lost agents nor artifacts to look at, and of each of those two groups, newest first together. */
  static newestOfEachGroup(items: NeedsYouItem[]): NeedsYouItem[] {
    const visible = items.toSorted((a, b) =>
      b.openedAt.localeCompare(a.openedAt),
    );
    const lost = visible.filter((item) => item.kind === 'stopped_responding');
    const quiet = visible.filter((item) => item.kind === 'artifact_to_look_at');
    const attention = visible.filter(
      (item) =>
        item.kind !== 'stopped_responding' &&
        item.kind !== 'artifact_to_look_at',
    );
    return [
      ...attention.slice(0, openItemLimit),
      ...lost.slice(0, openItemLimit),
      ...quiet.slice(0, openItemLimit),
    ].toSorted((a, b) => b.openedAt.localeCompare(a.openedAt));
  }
}
