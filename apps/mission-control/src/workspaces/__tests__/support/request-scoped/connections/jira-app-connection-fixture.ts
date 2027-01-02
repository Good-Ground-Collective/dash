import { jiraAppConnectionTable } from '#src/jira-agent-access/repositories/jira-app-connections/jira-app-connections-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const jiraAppConnectionFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(jiraAppConnectionTable).values({
      workspaceId: rows.workspace,
      site: 'team.atlassian.net',
      cloudId: 'cloud',
      connectedAt: new Date(),
    }),
};
