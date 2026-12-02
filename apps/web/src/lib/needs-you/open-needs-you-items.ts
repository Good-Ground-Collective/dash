import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';

/** The items waiting on the person: agents and objectives newest first, then mentions most urgent first (newest first among equals), then Jira issues earliest due first, so what is overdue or due today leads the week. Each change returns a new list. */
export class OpenNeedsYouItems {
  readonly items: readonly NeedsYouItem[];

  private constructor(items: readonly NeedsYouItem[]) {
    this.items = items;
  }

  get count(): number {
    return this.items.length;
  }

  /** An item already listed is replaced, not doubled. */
  opened(item: NeedsYouItem): OpenNeedsYouItems {
    return OpenNeedsYouItems.of([
      ...this.items.filter((existing) => existing.id !== item.id),
      item,
    ]);
  }

  resolved(item: NeedsYouItem): OpenNeedsYouItems {
    return OpenNeedsYouItems.of(
      this.items.filter((existing) => existing.id !== item.id),
    );
  }

  static of(items: readonly NeedsYouItem[]): OpenNeedsYouItems {
    const open = items.filter((item) => item.resolvedAt === null);
    const waiting = open.filter(
      (item) => item.kind !== 'jira_due_issue' && item.kind !== 'mention',
    );
    const mentions = open.filter((item) => item.kind === 'mention');
    const due = open.filter((item) => item.kind === 'jira_due_issue');
    return new OpenNeedsYouItems([
      ...waiting.toSorted(
        (left, right) => right.openedAt.getTime() - left.openedAt.getTime(),
      ),
      ...mentions.toSorted(
        (left, right) =>
          right.mention.urgency - left.mention.urgency ||
          right.openedAt.getTime() - left.openedAt.getTime(),
      ),
      ...due.toSorted(
        (left, right) =>
          left.issue.dueDate.localeCompare(right.issue.dueDate) ||
          left.issue.key.localeCompare(right.issue.key),
      ),
    ]);
  }
}
