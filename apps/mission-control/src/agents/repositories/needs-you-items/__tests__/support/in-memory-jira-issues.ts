import type {
  JiraDueNeedsYouItem,
  NeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import type {
  DueJiraIssue,
  JiraDueReplacement,
} from '#src/agents/repositories/needs-you-items/needs-you-item-jira-issues.ts';

/** The `jira_due_issue` items of `InMemoryNeedsYouItems`, held open once per connection and issue key as the Drizzle repository holds them. */
export class InMemoryJiraIssues {
  /** `sources` says whom and which connection each item was raised for. */
  static replace(props: {
    items: NeedsYouItem[];
    sources: Map<string, { userId: string; connectionId: string }>;
    userId: string;
    connectionId: string;
    issues: readonly DueJiraIssue[];
    resolveDueBefore: string | null;
  }): JiraDueReplacement {
    const { items } = props;
    const open = items.flatMap((item, index) =>
      item.kind === 'jira_due_issue' &&
      item.resolvedAt === null &&
      props.sources.get(item.id)?.connectionId === props.connectionId
        ? [{ item, index }]
        : [],
    );
    const found = new Set(props.issues.map(({ key }) => key));
    const result: JiraDueReplacement = {
      opened: [],
      changed: [],
      resolved: [],
    };

    for (const issue of props.issues) {
      const existing = open.find(({ item }) => item.issue.key === issue.key);
      if (existing === undefined) {
        const item: JiraDueNeedsYouItem = {
          id: crypto.randomUUID(),
          kind: 'jira_due_issue',
          issue: { ...issue },
          openedAt: new Date().toISOString(),
          resolvedAt: null,
        };
        items.push(item);
        props.sources.set(item.id, {
          userId: props.userId,
          connectionId: props.connectionId,
        });
        result.opened.push(item);
      } else if (
        JSON.stringify(existing.item.issue) !== JSON.stringify(issue)
      ) {
        const updated = { ...existing.item, issue: { ...issue } };
        items[existing.index] = updated;
        result.changed.push(updated);
      }
    }

    for (const { item, index } of open) {
      const gone =
        !found.has(item.issue.key) &&
        (props.resolveDueBefore === null ||
          item.issue.dueDate < props.resolveDueBefore);
      if (gone) {
        const closed = { ...item, resolvedAt: new Date().toISOString() };
        items[index] = closed;
        result.resolved.push(closed);
      }
    }
    return result;
  }
}
