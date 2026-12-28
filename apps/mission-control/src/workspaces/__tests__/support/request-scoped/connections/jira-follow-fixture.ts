import { connectionJiraFollowTable } from '#src/connections/repositories/jira-follows/jira-follows-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const jiraFollowFixture: RequestScopedFixture = {
  ownedBy: 'connection',
  seed: (executor, rows) =>
    executor.insert(connectionJiraFollowTable).values({
      connectionId: rows.connection,
      issueKey: 'APP-1',
      summary: 'An epic',
      kind: 'epic',
    }),
};
