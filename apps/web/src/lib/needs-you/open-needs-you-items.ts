import type { NeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
import { NeedsYouItemKinds } from '#lib/needs-you/needs-you-item-kinds.ts';

/** The items waiting on the person: agents and objectives newest first, then mentions most urgent first (newest first among equals), then Jira issues earliest due first, so what is overdue or due today leads the week, then artifacts to look at newest first. Each change returns a new list. */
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

  /** Whether an open question has the artifact attached. */
  asksAbout(artifactId: string): boolean {
    return this.items
      .flatMap((item) => NeedsYouItemKinds.openQuestions(item))
      .some((question) =>
        (question.ask.artifacts ?? []).some(
          (artifact) => artifact.artifactId === artifactId,
        ),
      );
  }

  /** The item without the question that was answered, or gone when that was its last open question. */
  answered(props: { itemId: string; questionId: string }): OpenNeedsYouItems {
    return OpenNeedsYouItems.of(
      this.items.flatMap((item) => {
        if (item.id !== props.itemId || !NeedsYouItemKinds.agent(item)) {
          return [item];
        }
        const asks = (item.asks ?? []).filter(
          (ask) => ask.questionId !== props.questionId,
        );
        if (asks.length === 0) return [];
        return [{ ...item, asks }];
      }),
    );
  }

  static of(items: readonly NeedsYouItem[]): OpenNeedsYouItems {
    const open = items.filter((item) => item.resolvedAt === null);
    const waiting = open.filter(
      (item) =>
        item.kind !== 'jira_due_issue' &&
        item.kind !== 'mention' &&
        item.kind !== 'artifact_to_look_at',
    );
    const mentions = open.filter((item) => item.kind === 'mention');
    const due = open.filter((item) => item.kind === 'jira_due_issue');
    const toLookAt = open.filter((item) => item.kind === 'artifact_to_look_at');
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
      ...toLookAt.toSorted(
        (left, right) => right.openedAt.getTime() - left.openedAt.getTime(),
      ),
    ]);
  }
}
