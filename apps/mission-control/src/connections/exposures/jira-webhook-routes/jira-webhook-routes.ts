import {
  type IntegrationRegistry,
  type SiteWebhooks,
  siteWebhooksCapability,
} from '@dash/integrations-core';
import { z } from 'zod';

import { webhookAcknowledgementSchema } from '#src/connections/contracts/connections.ts';
import { dispatchedDeliverySchema } from '#src/connections/contracts/webhook-events.ts';
import {
  WebhookNotFoundError,
  WebhookSignatureRejectedError,
} from '#src/connections/errors.ts';
import type { WebhookDeliveryRepository } from '#src/connections/repositories/webhook-deliveries/webhook-delivery-repository.ts';
import type { JiraWebhookVault } from '#src/connections/services/jira-webhook-vault/jira-webhook-vault.ts';
import type { WebhookDispatch } from '#src/connections/services/webhook-dispatch/webhook-dispatch.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

/** A delivery describes one issue, comment or sprint, so this is far above any genuine one. */
const webhookBodyLimitBytes = 5 * 1024 * 1024;

/** A delivery without a body reaches the handler without one, and fails the signature check. */
const rawBodySchema = z.instanceof(Buffer).catch(Buffer.alloc(0));

const jiraWebhookRoutesPropsSchema = z.object({
  provider: z.string().min(1),
  webhooks: z.custom<SiteWebhooks>(),
  vault: z.custom<JiraWebhookVault>(),
  deliveries: z.custom<WebhookDeliveryRepository>(),
  dispatch: z.custom<WebhookDispatch>(),
});

/**
 * `POST /integrations/<provider>/webhooks/:hookId`: finds the site webhook the path names,
 * checks the delivery's signature under that webhook's secret over the exact body bytes,
 * records it once, starts its processing when a module handles it, and answers 200, the only
 * status Atlassian counts as delivered. A delivery only says that something changed; nothing
 * in it is stored as the site's data.
 */
export class JiraWebhookRoutes {
  private readonly provider: string;
  private readonly webhooks: SiteWebhooks;
  private readonly vault: JiraWebhookVault;
  private readonly deliveries: WebhookDeliveryRepository;
  private readonly dispatch: WebhookDispatch;

  constructor(props: z.input<typeof jiraWebhookRoutesPropsSchema>) {
    const parsed = jiraWebhookRoutesPropsSchema.parse(props);
    this.provider = parsed.provider;
    this.webhooks = parsed.webhooks;
    this.vault = parsed.vault;
    this.deliveries = parsed.deliveries;
    this.dispatch = parsed.dispatch;
  }

  /** Registers the route in its own scope, whose only body parser keeps the bytes as a `Buffer`. */
  register(app: ZodFastifyInstance): void {
    void app.register(async (scope) => {
      scope.removeAllContentTypeParsers();
      scope.addContentTypeParser(
        'application/json',
        { parseAs: 'buffer', bodyLimit: webhookBodyLimitBytes },
        (_request, body, done) => {
          done(null, body);
        },
      );
      this.route(scope);
    });
  }

  private route(scope: ZodFastifyInstance): void {
    scope.post(
      `/integrations/${this.provider}/webhooks/:hookId`,
      {
        config: RouteWrites.machine('Jira delivers webhooks'),
        bodyLimit: webhookBodyLimitBytes,
        schema: {
          params: z.object({ hookId: z.string() }),
          response: { 200: webhookAcknowledgementSchema },
        },
      },
      async (request, reply) => {
        const hook = await this.vault.open({ hookId: request.params.hookId });
        if (hook === null) {
          throw new WebhookNotFoundError();
        }
        const verified =
          hook.secret === null
            ? null
            : await this.webhooks.verify({
                secret: hook.secret,
                headers: request.headers,
                body: rawBodySchema.parse(request.body),
              });
        if (verified === null) {
          throw new WebhookSignatureRejectedError();
        }

        const delivery = {
          ...verified,
          deliveryId: `${hook.hookId}:${verified.deliveryId}`,
          installationId: hook.site,
        };
        const dispatched = dispatchedDeliverySchema.parse({
          ...delivery,
          provider: this.provider,
        });
        const handled = this.dispatch.handles(dispatched);
        const { duplicate } = await this.deliveries.record({
          provider: this.provider,
          delivery,
          dispatchPending: handled,
        });
        if (handled) {
          await this.dispatch.start(dispatched);
        }
        await this.vault.markDelivered({
          hookId: hook.hookId,
          at: new Date(),
          event: delivery.event,
        });

        return reply.code(200).send({
          deliveryId: delivery.deliveryId,
          status: duplicate ? 'duplicate' : 'recorded',
        });
      },
    );
  }

  /** One receiver for each integration that checks site webhooks, and none without a vault. */
  static offered(props: {
    registry: IntegrationRegistry;
    jiraWebhookVault: JiraWebhookVault | null;
    deliveries: WebhookDeliveryRepository;
    dispatch: WebhookDispatch;
  }): JiraWebhookRoutes[] {
    const { jiraWebhookVault: vault, deliveries, dispatch } = props;
    if (vault === null) {
      return [];
    }
    return props.registry.offering(siteWebhooksCapability).map(
      ({ integration, implementation }) =>
        new JiraWebhookRoutes({
          provider: integration.provider,
          webhooks: implementation,
          vault,
          deliveries,
          dispatch,
        }),
    );
  }
}
