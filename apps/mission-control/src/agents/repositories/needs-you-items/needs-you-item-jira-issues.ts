import { and, eq, inArray, sql } from 'drizzle-orm';

import type { JiraDueNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import {
  needsYouItemTable,
  openJiraIssueItem,
} from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** A due Jira issue as one read of a connection found it. */
export interface DueJiraIssue {
  key: string;
  summary: string;
  url: string;
  dueDate: string;
}

/** What a replace did to a connection's open items. `changed` are items that stayed open with a new summary, link or due date. */
export interface JiraDueReplacement {
  opened: JiraDueNeedsYouItem[];
  changed: JiraDueNeedsYouItem[];
  resolved: JiraDueNeedsYouItem[];
}

type NeedsYouItemRow = typeof needsYouItemTable.$inferSelect;

/** The `jira_due_issue` rows: an issue of a connection due this week, held open once per connection and key. */
export class NeedsYouItemJiraIssues {
  /**
   * Makes the connection's open items match `issues`: opens what is new, updates what changed,
   * and resolves what a read no longer found. A read cut short by its cap passes
   * `resolveDueBefore`, the due date of the last issue it kept. Every issue due earlier than
   * that would have been in the read if it still matched, so only those are resolved.
   */
  static async replace(props: {
    executor: DatabaseExecutor;
    userId: string;
    connectionId: string;
    issues: readonly DueJiraIssue[];
    resolveDueBefore: string | null;
  }): Promise<JiraDueReplacement> {
    const { executor, connectionId } = props;
    const open = await executor
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          openJiraIssueItem,
          eq(needsYouItemTable.connectionId, connectionId),
        ),
      );
    const openByKey = new Map(open.map((row) => [row.issueKey, row]));

    const opened: JiraDueNeedsYouItem[] = [];
    const changed: JiraDueNeedsYouItem[] = [];
    for (const issue of props.issues) {
      const existing = openByKey.get(issue.key);
      if (existing === undefined) {
        const row = await NeedsYouItemJiraIssues.insert({ ...props, issue });
        if (row !== undefined) opened.push(NeedsYouItemRows.jiraDueItem(row));
      } else if (NeedsYouItemJiraIssues.differs({ row: existing, issue })) {
        const row = await NeedsYouItemJiraIssues.update({
          executor,
          id: existing.id,
          issue,
        });
        if (row !== undefined) changed.push(NeedsYouItemRows.jiraDueItem(row));
      }
    }

    const found = new Set(props.issues.map(({ key }) => key));
    const resolved = await NeedsYouItemJiraIssues.resolveGone({
      executor,
      gone: open.filter(
        ({ issueKey, issueDueDate }) =>
          issueKey !== null &&
          !found.has(issueKey) &&
          (props.resolveDueBefore === null ||
            (issueDueDate !== null && issueDueDate < props.resolveDueBefore)),
      ),
    });

    return { opened, changed, resolved };
  }

  private static async insert(props: {
    executor: DatabaseExecutor;
    userId: string;
    connectionId: string;
    issue: DueJiraIssue;
  }): Promise<NeedsYouItemRow | undefined> {
    const [row] = await props.executor
      .insert(needsYouItemTable)
      .values({
        kind: 'jira_due_issue',
        ownerUserId: props.userId,
        connectionId: props.connectionId,
        issueKey: props.issue.key,
        issueSummary: props.issue.summary,
        issueUrl: props.issue.url,
        issueDueDate: props.issue.dueDate,
      })
      .returning();
    return row;
  }

  private static async update(props: {
    executor: DatabaseExecutor;
    id: string;
    issue: DueJiraIssue;
  }): Promise<NeedsYouItemRow | undefined> {
    const [row] = await props.executor
      .update(needsYouItemTable)
      .set({
        issueSummary: props.issue.summary,
        issueUrl: props.issue.url,
        issueDueDate: props.issue.dueDate,
      })
      .where(eq(needsYouItemTable.id, props.id))
      .returning();
    return row;
  }

  private static async resolveGone(props: {
    executor: DatabaseExecutor;
    gone: readonly NeedsYouItemRow[];
  }): Promise<JiraDueNeedsYouItem[]> {
    if (props.gone.length === 0) return [];

    const rows = await props.executor
      .update(needsYouItemTable)
      .set({ resolvedAt: sql`now()` })
      .where(
        and(
          openJiraIssueItem,
          inArray(
            needsYouItemTable.id,
            props.gone.map(({ id }) => id),
          ),
        ),
      )
      .returning();
    return rows.map((row) => NeedsYouItemRows.jiraDueItem(row));
  }

  private static differs(props: {
    row: NeedsYouItemRow;
    issue: DueJiraIssue;
  }): boolean {
    return (
      props.row.issueSummary !== props.issue.summary ||
      props.row.issueUrl !== props.issue.url ||
      props.row.issueDueDate !== props.issue.dueDate
    );
  }
}
