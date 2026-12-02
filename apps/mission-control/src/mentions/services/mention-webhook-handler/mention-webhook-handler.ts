import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import {
  type DispatchedDelivery,
  type WebhookEventHandler,
  webhookStepRetries,
} from '#src/connections/contracts/webhook-events.ts';
import type { MentionDeliveries } from '#src/mentions/services/mention-deliveries/mention-deliveries.ts';

const mentionWebhookHandlerPropsSchema = z.object({
  event: z.string().min(1),
  actions: z.array(z.string().min(1)).readonly(),
  deliveries: z.custom<MentionDeliveries>(),
});

/** Collects the mentions a GitHub delivery of one event carries, as a step of the delivery's workflow. */
export class MentionWebhookHandler implements WebhookEventHandler {
  readonly provider = 'github';
  readonly event: string;
  readonly actions: readonly string[];
  private readonly deliveries: MentionDeliveries;

  constructor(props: z.input<typeof mentionWebhookHandlerPropsSchema>) {
    const parsed = mentionWebhookHandlerPropsSchema.parse(props);
    this.event = parsed.event;
    this.actions = parsed.actions;
    this.deliveries = parsed.deliveries;
  }

  async handle(delivery: DispatchedDelivery): Promise<void> {
    await DBOS.runStep(() => this.deliveries.collectFrom(delivery), {
      ...webhookStepRetries,
      name: 'mentionsCollectFromDelivery',
    });
  }
}
