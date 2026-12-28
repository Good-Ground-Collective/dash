import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const jiraCredentialFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(connectionJiraCredentialTable).values({
      connectionId: rows.connection,
      workspaceId: rows.workspace,
      connectedBy: rows.bench,
      site: 'team.atlassian.net',
      email: 'ada@example.com',
      sealedToken: 'sealed',
      lastFour: 'abcd',
    }),
};
