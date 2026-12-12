import { z } from 'zod';

import { FakeJira } from '#src/__tests__/support/fake-jira.ts';
import type {
  FakeJiraField,
  FakeJiraIssue,
} from '#src/__tests__/support/fake-jira-contracts.ts';
import { HttpJiraFieldLookup } from '#src/services/jira-field-lookup/jira-field-lookup.ts';
import { HttpJiraSearch } from '#src/services/jira-search/jira-search.ts';
import { JiraTaskTracker } from '#src/services/jira-task-tracker/jira-task-tracker.ts';

export const jiraTestSite = 'example.atlassian.net';

export const missingKey = 'DL-999';

export const ideaOnboarding: FakeJiraIssue = {
  id: '10001',
  key: 'IDEA-1',
  summary: 'Faster onboarding',
  issueType: 'Idea',
  statusCategory: 'indeterminate',
  priority: 'High',
  dueDate: '2026-12-31',
  updated: '2026-11-10T09:00:00.000+0000',
  implementedBy: ['DL-10', 'DL-11'],
};

export const epicSetup: FakeJiraIssue = {
  id: '10010',
  key: 'DL-10',
  summary: 'Guided setup',
  issueType: 'Epic',
  statusCategory: 'indeterminate',
  priority: 'Medium',
  updated: '2026-11-11T09:00:00.000+0000',
};

export const epicSampleData: FakeJiraIssue = {
  id: '10011',
  key: 'DL-11',
  summary: 'Sample data',
  issueType: 'Epic',
  statusCategory: 'done',
  priority: 'Lowest',
};

export const epicStandalone: FakeJiraIssue = {
  id: '10012',
  key: 'DL-12',
  summary: 'Standalone epic',
  issueType: 'Epic',
  priority: 'Critical',
};

export const roadmap: readonly FakeJiraIssue[] = [
  ideaOnboarding,
  epicSetup,
  epicSampleData,
  epicStandalone,
  {
    id: '10020',
    key: 'DL-20',
    summary: 'Setup wizard shell',
    issueType: 'Task',
    statusCategory: 'done',
    assignee: 'Ada Example',
    parent: 'DL-10',
    updated: '2026-11-20T10:30:00.000+0000',
  },
  {
    id: '10021',
    key: 'DL-21',
    summary: 'Wizard copy',
    issueType: 'Task',
    parent: 'DL-10',
  },
  {
    id: '10022',
    key: 'DL-22',
    summary: 'Seed script',
    issueType: 'Task',
    parent: 'DL-11',
  },
  {
    id: '10023',
    key: 'DL-23',
    summary: 'Loose child',
    issueType: 'Task',
    parent: 'DL-12',
  },
];

export const engineerFields: FakeJiraField[] = [
  { id: 'customfield_1', name: 'Engineer', custom: true },
  { id: 'customfield_2', name: 'Assigned Engineer', custom: true },
];

export const adaUser = {
  accountId: 'a',
  displayName: 'Ada Example',
  avatarUrls: { '48x48': 'https://avatar.atlassian.test/ada/48' },
};

/** Builds the roadmap with the idea and epic replaced by the given overrides. */
export class Roadmaps {
  static with(overrides: {
    idea?: Partial<FakeJiraIssue>;
    epic?: Partial<FakeJiraIssue>;
  }): FakeJiraIssue[] {
    return roadmap.map((issue) => {
      if (issue.key === ideaOnboarding.key) {
        return { ...issue, ...overrides.idea };
      }
      if (issue.key === epicSetup.key) {
        return { ...issue, ...overrides.epic };
      }
      return issue;
    });
  }
}

const trackerJiraPropsSchema = z.object({
  jira: z.instanceof(FakeJira),
});

/** A Jira tracker reading a fake Jira server that holds synthetic issues. */
export class TrackerJira {
  readonly jira: FakeJira;

  private constructor(props: z.input<typeof trackerJiraPropsSchema>) {
    this.jira = trackerJiraPropsSchema.parse(props).jira;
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

  search(): HttpJiraSearch {
    return new HttpJiraSearch({
      site: jiraTestSite,
      email: 'reader@example.com',
      token: 'synthetic-token',
      fetch: this.jira.fetch(),
    });
  }

  fieldLookup(): HttpJiraFieldLookup {
    return new HttpJiraFieldLookup({
      site: jiraTestSite,
      email: 'reader@example.com',
      token: 'synthetic-token',
      fetch: this.jira.fetch(),
    });
  }

  async stop(): Promise<void> {
    await this.jira.stop();
  }

  static async start(
    issues: readonly FakeJiraIssue[],
    fields: readonly FakeJiraField[] = [],
  ): Promise<TrackerJira> {
    const jira = new FakeJira({ issues: [...issues], fields: [...fields] });
    await jira.start();
    return new TrackerJira({ jira });
  }

  static children(props: { count: number; parent: string }): FakeJiraIssue[] {
    return Array.from({ length: props.count }, (_, index) => ({
      key: `DL-${String(100 + index)}`,
      summary: `Child ${String(index)}`,
      issueType: 'Task',
      parent: props.parent,
    }));
  }

  static epics(count: number): FakeJiraIssue[] {
    return Array.from({ length: count }, (_, index) => ({
      key: `EP-${String(1 + index)}`,
      summary: `Epic ${String(index)}`,
      issueType: 'Epic',
    }));
  }
}
