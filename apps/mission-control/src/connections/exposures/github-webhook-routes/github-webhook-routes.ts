import type { ConnectFlow } from '@dash/integrations-core';
import { z } from 'zod';

import { githubWebhookSchema } from '#src/connections/contracts/github-webhook/github-webhook.ts';
import type { WebhookDeliveryRepository } from '#src/connections/repositories/webhook-deliveries/webhook-delivery-repository.ts';
import type { ConnectionAccess } from '#src/connections/services/connection-access/connection-access.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const githubWebhookRoutesPropsSchema = z.object({
  flow: z.custom<ConnectFlow>(),
  deliveries: z.custom<WebhookDeliveryRepository>(),
  access: z.custom<ConnectionAccess>(),
});

/**
 * `GET /api/github/webhook`: the GitHub App's page, and the time and event of the last delivery
 * GitHub made to it. The App and its webhook belong to the deployment, so every signed-in person
 * is told the same, whatever their workspace.
 */
export class GithubWebhookRoutes {
  private readonly flow: ConnectFlow;
  private readonly deliveries: WebhookDeliveryRepository;
  private readonly access: ConnectionAccess;

  constructor(props: z.input<typeof githubWebhookRoutesPropsSchema>) {
    const parsed = githubWebhookRoutesPropsSchema.parse(props);
    this.flow = parsed.flow;
    this.deliveries = parsed.deliveries;
    this.access = parsed.access;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/github/webhook',
      { schema: { response: { 200: githubWebhookSchema } } },
      async (request) => {
        await this.access.reader(request);
        const latest = await this.deliveries.latest({ provider: 'github' });
        return {
          appUrl: this.flow.appPageUrl(),
          lastDeliveryAt: latest?.receivedAt.toISOString() ?? null,
          lastEvent: latest?.event ?? null,
        };
      },
    );
  }

  /** The route for GitHub's App; no other provider has one. */
  static offered(props: {
    module: { deliveries: WebhookDeliveryRepository };
    flow: ConnectFlow;
    owned: { provider: string };
    access: ConnectionAccess;
  }): GithubWebhookRoutes[] {
    if (props.owned.provider !== 'github') {
      return [];
    }
    return [
      new GithubWebhookRoutes({
        flow: props.flow,
        deliveries: props.module.deliveries,
        access: props.access,
      }),
    ];
  }
}
