import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import { jiraServiceAccountParamsSchema } from '#src/connections/contracts/jira-service-accounts/jira-service-accounts.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import { jiraAgentSitesSchema } from '#src/jira-agent-access/contracts/jira-agent-access.ts';
import type { JiraAgentSiteList } from '#src/jira-agent-access/services/jira-agent-site-list/jira-agent-site-list.ts';
import type { JiraAppConnecting } from '#src/jira-agent-access/services/jira-app-connecting/jira-app-connecting.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const response = { 200: jiraAgentSitesSchema };
const schema = { params: jiraServiceAccountParamsSchema, response };

const jiraAgentAccessRoutesPropsSchema = z.object({
  sites: z.custom<JiraAgentSiteList>(),
  apps: z.custom<JiraAppConnecting>(),
  access: z.custom<ConnectionAccess>(),
});

/**
 * What the active workspace's agents have on its Jira sites:
 * - `GET /api/jira/agent-access`: every site, for every member.
 * - `PUT /api/jira/agent-access/:site/app`: connects the app, with no body. Needs
 *   `connections:manage` and a Jira admin of the site.
 * - `DELETE` on the same path: disconnects it. Needs `connections:manage`. It leaves the app
 *   installed on the site.
 *
 * All three answer the whole list, which holds no cloud id, account id, secret or login.
 */
export class JiraAgentAccessRoutes {
  private readonly sites: JiraAgentSiteList;
  private readonly apps: JiraAppConnecting;
  private readonly access: ConnectionAccess;

  constructor(props: z.input<typeof jiraAgentAccessRoutesPropsSchema>) {
    const parsed = jiraAgentAccessRoutesPropsSchema.parse(props);
    this.sites = parsed.sites;
    this.apps = parsed.apps;
    this.access = parsed.access;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/jira/agent-access',
      { schema: { response } },
      async (request) => {
        const { workspaceId } = await this.access.reader(request);
        return this.sites.list({ workspaceId });
      },
    );

    app.put(
      '/api/jira/agent-access/:site/app',
      { config: RouteWrites.browser(), schema },
      async (request) => {
        const change = await this.changing(request, request.params.site);
        await this.apps.connect(change);
        return this.sites.list(change);
      },
    );

    app.delete(
      '/api/jira/agent-access/:site/app',
      { config: RouteWrites.browser(), schema },
      async (request) => {
        const change = await this.changing(request, request.params.site);
        await this.apps.disconnect(change);
        return this.sites.list(change);
      },
    );
  }

  private async changing(request: FastifyRequest, site: string) {
    const { userId, workspaceId } = await this.access.manager(request);
    return { userId, workspaceId, site };
  }
}
