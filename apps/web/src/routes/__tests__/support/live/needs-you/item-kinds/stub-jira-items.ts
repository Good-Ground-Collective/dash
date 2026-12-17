/** An open Jira issue assigned to the viewer that is due by the end of this week. */
export interface StubJiraDueNeedsYouItem {
  id: string;
  kind: 'jira_due_issue';
  issue: { key: string; summary: string; url: string; dueDate: string };
  openedAt: string;
  resolvedAt: string | null;
}

/** The Jira issue items the Needs you stub can hold. */
export class StubJiraItems {
  static named(props: {
    overdue: boolean;
    minutesAgo: number;
  }): StubJiraDueNeedsYouItem {
    const key = props.overdue ? 'DL-10' : 'DL-11';
    return {
      id: `b0000000-0000-4000-8000-0000000000${props.overdue ? '09' : '10'}`,
      kind: 'jira_due_issue',
      issue: {
        key,
        summary: props.overdue
          ? 'Draft the synthetic report'
          : 'Review the synthetic plan',
        url: `https://example.atlassian.net/browse/${key}`,
        dueDate: StubJiraItems.daysFromToday(props.overdue ? -1 : 2),
      },
      openedAt: new Date(Date.now() - props.minutesAgo * 60_000).toISOString(),
      resolvedAt: null,
    };
  }

  private static daysFromToday(days: number): string {
    const day = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    return day.toISOString().slice(0, 10);
  }
}
