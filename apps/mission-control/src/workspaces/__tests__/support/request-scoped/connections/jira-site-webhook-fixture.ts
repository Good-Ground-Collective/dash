import { jiraSiteWebhookTable } from '#src/connections/repositories/jira-site-webhooks/jira-site-webhooks-table.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

export const jiraSiteWebhookFixture: RequestScopedFixture = {
  ownedBy: 'workspace',
  seed: (executor, rows) =>
    executor.insert(jiraSiteWebhookTable).values({
      id: crypto.randomUUID(),
      workspaceId: rows.workspace,
      site: 'team.atlassian.net',
      sealedSecret: 'sealed',
    }),
};
