import { jiraServiceAccountTable } from '#src/connections/repositories/jira-service-accounts/jira-service-accounts-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const jiraServiceAccountFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(jiraServiceAccountTable).values({
      id: crypto.randomUUID(),
      workspaceId: rows.workspace,
      site: 'team.atlassian.net',
      cloudId: 'cloud',
      baseUrl: 'https://api.atlassian.com/ex/jira/cloud',
      clientId: 'client',
      sealedSecret: 'sealed',
      sealedAccessToken: 'sealed',
      accessTokenExpiresAt: new Date(),
      accountId: 'bot',
      accountName: 'Bot',
      missingPermissions: [],
      checkedAt: new Date(),
      createdAt: new Date(),
    }),
};
