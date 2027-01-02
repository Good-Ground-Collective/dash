import type { IntegrationRegistry } from '@dash/integrations-core';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  jiraServiceAccountBodySchema,
  jiraServiceAccountParamsSchema,
  jiraServiceAccountStateSchema,
} from '#src/connections/contracts/jira-service-accounts/jira-service-accounts.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import { AtlassianJiraServiceAccountProbe } from '#src/connections/services/jira-service-account-probe/jira-service-account-probe.ts';
import type { JiraServiceAccountVault } from '#src/connections/services/jira-service-account-vault/jira-service-account-vault.ts';
import {
  type JiraServiceAccounts,
  VaultedJiraServiceAccounts,
} from '#src/connections/services/jira-service-accounts/jira-service-accounts.ts';
import {
  defaultJiraSiteThrottleSettings,
  WindowJiraSiteThrottle,
} from '#src/connections/services/jira-site-throttle/jira-site-throttle.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const schema = {
  params: jiraServiceAccountParamsSchema,
  response: { 200: jiraServiceAccountStateSchema },
};

const jiraServiceAccountRoutesPropsSchema = z.object({
  accounts: z.custom<JiraServiceAccounts>(),
  access: z.custom<ConnectionAccess>(),
});

/**
 * The service account of one of the active workspace's Jira sites:
 * - `GET /api/jira/agent-access/:site/service-account`: the account, or null.
 * - `PUT` on the same path: checks a client id and secret with Atlassian and keeps them.
 *   Refuses with 422 an account that can't sign in or can't reach the site.
 * - `POST …/service-account/check`: checks the kept account again.
 * - `DELETE` on the account's path: removes it.
 *
 * Every member reads it; the others need `connections:manage`. A site the workspace has not
 * connected gets 404. The secret and the logins are never returned. Changes are rate-limited
 * for each person, apart from the site routes' changes.
 */
export class JiraServiceAccountRoutes {
  private readonly accounts: JiraServiceAccounts;
  private readonly access: ConnectionAccess;

  constructor(props: z.input<typeof jiraServiceAccountRoutesPropsSchema>) {
    const parsed = jiraServiceAccountRoutesPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.access = parsed.access;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/jira/agent-access/:site/service-account',
      { schema },
      async (request) => {
        const { workspaceId } = await this.access.reader(request);
        return this.accounts.view({ workspaceId, site: request.params.site });
      },
    );

    app.put(
      '/api/jira/agent-access/:site/service-account',
      {
        config: RouteWrites.browser(),
        schema: { ...schema, body: jiraServiceAccountBodySchema },
      },
      async (request) =>
        this.accounts.add({
          ...request.body,
          ...(await this.changing(request, request.params.site)),
        }),
    );

    app.post(
      '/api/jira/agent-access/:site/service-account/check',
      { config: RouteWrites.browser(), schema },
      async (request) =>
        this.accounts.check(await this.changing(request, request.params.site)),
    );

    app.delete(
      '/api/jira/agent-access/:site/service-account',
      { config: RouteWrites.browser(), schema },
      async (request) =>
        this.accounts.remove(await this.changing(request, request.params.site)),
    );
  }

  private async changing(request: FastifyRequest, site: string) {
    const { userId, workspaceId } = await this.access.manager(request);
    return { userId, workspaceId, site };
  }

  /** The routes, or null when either vault is missing or no provider signs in service accounts. */
  static offered(props: {
    registry: IntegrationRegistry;
    sites: JiraSiteVault | null;
    vault: JiraServiceAccountVault | null;
    access: ConnectionAccess;
  }): JiraServiceAccountRoutes | null {
    const probe = AtlassianJiraServiceAccountProbe.offered(props.registry);
    if (props.sites === null || props.vault === null || probe === null) {
      return null;
    }
    return new JiraServiceAccountRoutes({
      accounts: new VaultedJiraServiceAccounts({
        sites: props.sites,
        vault: props.vault,
        probe,
        throttle: new WindowJiraSiteThrottle(defaultJiraSiteThrottleSettings),
      }),
      access: props.access,
    });
  }
}
