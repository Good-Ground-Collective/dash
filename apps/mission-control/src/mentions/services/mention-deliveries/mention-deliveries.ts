import type { WebhookMentionReader } from '@dash/integrations-core';
import { z } from 'zod';

import type { DispatchedDelivery } from '#src/connections/contracts/webhook-events.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { MentionRecipientRepository } from '#src/mentions/repositories/mention-recipients/mention-recipient-repository.ts';
import type { WebhookPayloadRepository } from '#src/mentions/repositories/webhook-payloads/webhook-payload-repository.ts';
import type { MentionCollection } from '#src/mentions/services/mention-collection/mention-collection.ts';

const webhookMentionDeliveriesPropsSchema = z.object({
  reader: z
    .custom<WebhookMentionReader>()
    .nullable()
    .describe('Null when no integration reads mentions from webhooks.'),
  payloads: z.custom<WebhookPayloadRepository>(),
  people: z.custom<MentionRecipientRepository>(),
  connections: z.custom<Pick<ConnectionRepository, 'connectionIdsFor'>>(),
  collection: z.custom<MentionCollection>(),
});

/** Collects the mentions a stored webhook delivery carries. */
export interface MentionDeliveries {
  /** Answers how many mentions were kept, which is none for a delivery that names nobody Dash knows. Collecting the same delivery again keeps nothing twice. */
  collectFrom(delivery: DispatchedDelivery): Promise<number>;
}

/**
 * Reads a stored GitHub delivery's text, finds the Dash people whose linked GitHub account it
 * names, and collects it for each of them through the noise rules. The connection recorded
 * with a mention is the installation's, so the mention goes if the installation is removed.
 */
export class WebhookMentionDeliveries implements MentionDeliveries {
  private readonly reader: WebhookMentionReader | null;
  private readonly payloads: WebhookPayloadRepository;
  private readonly people: MentionRecipientRepository;
  private readonly connections: Pick<ConnectionRepository, 'connectionIdsFor'>;
  private readonly collection: MentionCollection;

  constructor(props: z.input<typeof webhookMentionDeliveriesPropsSchema>) {
    const parsed = webhookMentionDeliveriesPropsSchema.parse(props);
    this.reader = parsed.reader;
    this.payloads = parsed.payloads;
    this.people = parsed.people;
    this.connections = parsed.connections;
    this.collection = parsed.collection;
  }

  async collectFrom(delivery: DispatchedDelivery): Promise<number> {
    const payload = await this.payloads.payload({
      provider: delivery.provider,
      deliveryId: delivery.deliveryId,
    });
    if (this.reader === null || payload === null) {
      return 0;
    }
    const written = this.reader.read({
      event: delivery.event,
      action: delivery.action,
      payload,
    });
    const people = await this.people.githubPeople({
      logins: written.flatMap(({ mentions }) =>
        mentions.map(({ handle }) => handle),
      ),
    });
    if (people.length === 0) {
      return 0;
    }

    const connectionId = await this.connectionOf(delivery);
    const now = new Date();
    let stored = 0;
    for (const person of people) {
      const handle = person.login.toLowerCase();
      const collected = await this.collection.collect({
        recipient: { userId: person.userId, connectionId, handle },
        mentions: written.filter(({ mentions }) =>
          mentions.some((named) => named.handle.toLowerCase() === handle),
        ),
        now,
      });
      stored += collected.stored;
    }
    return stored;
  }

  private async connectionOf(
    delivery: DispatchedDelivery,
  ): Promise<string | null> {
    const { installationId } = delivery;
    if (installationId === null) {
      return null;
    }
    const ids = await this.connections.connectionIdsFor({
      provider: delivery.provider,
      installationIds: [installationId],
    });
    return ids.get(installationId) ?? null;
  }
}
