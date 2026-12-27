import {
  type IntegrationRegistry,
  siteWebhookAdministrationCapability,
} from '@dash/integrations-core';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import { jiraSiteWebhookSchema } from '#src/connections/contracts/jira-site-webhooks/jira-site-webhooks.ts';
import { jiraSiteParamsSchema } from '#src/connections/contracts/jira-sites.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import { ConnectPaths } from '#src/connections/services/connect-paths/connect-paths.ts';
import type { JiraSiteThrottle } from '#src/connections/services/jira-site-throttle/jira-site-throttle.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import {
  type JiraSiteWebhooks,
  VaultedJiraSiteWebhooks,
} from '#src/connections/services/jira-site-webhooks/jira-site-webhooks.ts';
import type { JiraWebhookVault } from '#src/connections/services/jira-webhook-vault/jira-webhook-vault.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const jiraSiteWebhookRoutesPropsSchema = z.object({
  webhooks: z.custom<JiraSiteWebhooks>(),
  access: z.custom<ConnectionAccess>(),
});

/**
 * The webhook one of the person's own Jira sites sends Dash:
 * - `GET /api/jira/sites/:id/webhook`: not registered, or registered with its last delivery's time
 *   and event.
 * - `POST /api/jira/sites/:id/webhook`: registers it with Jira under a new secret.
 * - `POST /api/jira/sites/:id/webhook/rotate`: gives it a new secret, or 409 when none is
 *   registered.
 *
 * Changes need `connections:manage` and a Jira admin's token, without which they answer 403
 * `JIRA_ADMIN_REQUIRED`. A site the person didn't add to the active workspace gets 404. The
 * secret is never returned. Changes share the site routes' rate limit, and one made while the
 * same site's webhook is being changed gets 409 `JIRA_WEBHOOK_BUSY`.
 */
export class JiraSiteWebhookRoutes {
  private readonly webhooks: JiraSiteWebhooks;
  private readonly access: ConnectionAccess;

  constructor(props: z.input<typeof jiraSiteWebhookRoutesPropsSchema>) {
    const parsed = jiraSiteWebhookRoutesPropsSchema.parse(props);
    this.webhooks = parsed.webhooks;
    this.access = parsed.access;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/jira/sites/:id/webhook',
      {
        schema: {
          params: jiraSiteParamsSchema,
          response: { 200: jiraSiteWebhookSchema },
        },
      },
      async (request) => {
        const { userId, workspaceId } = await this.access.reader(request);
        return this.webhooks.state({
          userId,
          workspaceId,
          connectionId: request.params.id,
        });
      },
    );

    app.post(
      '/api/jira/sites/:id/webhook',
      {
        config: RouteWrites.browser(),
        schema: {
          params: jiraSiteParamsSchema,
          response: { 201: jiraSiteWebhookSchema },
        },
      },
      async (request, reply) => {
        const owner = await this.changing(request, request.params.id);
        return reply.code(201).send(await this.webhooks.register(owner));
      },
    );

    app.post(
      '/api/jira/sites/:id/webhook/rotate',
      {
        config: RouteWrites.browser(),
        schema: {
          params: jiraSiteParamsSchema,
          response: { 200: jiraSiteWebhookSchema },
        },
      },
      async (request) =>
        this.webhooks.rotate(await this.changing(request, request.params.id)),
    );
  }

  private async changing(request: FastifyRequest, connectionId: string) {
    const { userId, workspaceId } = await this.access.manager(request);
    return { userId, workspaceId, connectionId };
  }

  /**
   * The routes over both vaults, or null when either is missing or no provider administers Jira
   * site webhooks.
   */
  static offered(props: {
    registry: IntegrationRegistry;
    vault: JiraSiteVault | null;
    webhooks: JiraWebhookVault | null;
    throttle: JiraSiteThrottle;
    access: ConnectionAccess;
    baseUrl: string;
  }): JiraSiteWebhookRoutes | null {
    const administration = props.registry
      .offering(siteWebhookAdministrationCapability)
      .find(({ integration }) => integration.provider === 'jira');
    if (
      props.vault === null ||
      props.webhooks === null ||
      administration === undefined
    ) {
      return null;
    }
    return new JiraSiteWebhookRoutes({
      webhooks: new VaultedJiraSiteWebhooks({
        sites: props.vault,
        webhooks: props.webhooks,
        administration: administration.implementation,
        throttle: props.throttle,
        paths: new ConnectPaths({
          provider: administration.integration.provider,
          baseUrl: props.baseUrl,
        }),
      }),
      access: props.access,
    });
  }
}
