import {
  FakeJira,
  type FakeJiraIssue,
} from '#src/__tests__/support/fake-jira.ts';
import { JiraTaskTracker } from '#src/services/jira-task-tracker/jira-task-tracker.ts';

export const jiraTestSite = 'example.atlassian.net';

export const ideaOnboarding: FakeJiraIssue = {
  key: 'IDEA-1',
  summary: 'Faster onboarding',
  issuetype: 'Idea',
  statusCategory: 'indeterminate',
  priority: 'High',
  duedate: '2026-12-31',
  updated: '2026-11-10T09:00:00.000+0000',
  implementedBy: ['DL-10', 'DL-11'],
};

export const epicSetup: FakeJiraIssue = {
  key: 'DL-10',
  summary: 'Guided setup',
  issuetype: 'Epic',
  statusCategory: 'indeterminate',
  priority: 'Medium',
  updated: '2026-11-11T09:00:00.000+0000',
};

export const epicSampleData: FakeJiraIssue = {
  key: 'DL-11',
  summary: 'Sample data',
  issuetype: 'Epic',
  statusCategory: 'done',
  priority: 'Lowest',
};

export const epicStandalone: FakeJiraIssue = {
  key: 'DL-12',
  summary: 'Standalone epic',
  issuetype: 'Epic',
  priority: 'Critical',
};

export const roadmap: readonly FakeJiraIssue[] = [
  ideaOnboarding,
  epicSetup,
  epicSampleData,
  epicStandalone,
  {
    key: 'DL-20',
    summary: 'Setup wizard shell',
    issuetype: 'Task',
    statusCategory: 'done',
    assignee: 'Ada Example',
    parent: 'DL-10',
    updated: '2026-11-20T10:30:00.000+0000',
  },
  { key: 'DL-21', summary: 'Wizard copy', issuetype: 'Task', parent: 'DL-10' },
  { key: 'DL-22', summary: 'Seed script', issuetype: 'Task', parent: 'DL-11' },
  { key: 'DL-23', summary: 'Loose child', issuetype: 'Task', parent: 'DL-12' },
];

/** A Jira tracker reading a fake Jira server that holds synthetic issues. */
export class TrackerJira {
  readonly jira: FakeJira;

  private constructor(jira: FakeJira) {
    this.jira = jira;
  }

  tracker(followedKeys: string[]): JiraTaskTracker {
    return new JiraTaskTracker({
      site: jiraTestSite,
      email: 'reader@example.com',
      token: 'synthetic-token',
      followedKeys,
      fetch: this.jira.fetch(),
    });
  }

  async stop(): Promise<void> {
    await this.jira.stop();
  }

  static async start(issues: readonly FakeJiraIssue[]): Promise<TrackerJira> {
    const jira = new FakeJira(issues);
    await jira.start();
    return new TrackerJira(jira);
  }

  static children(props: { count: number; parent: string }): FakeJiraIssue[] {
    return Array.from({ length: props.count }, (_, index) => ({
      key: `DL-${String(100 + index)}`,
      summary: `Child ${String(index)}`,
      issuetype: 'Task',
      parent: props.parent,
    }));
  }
}
