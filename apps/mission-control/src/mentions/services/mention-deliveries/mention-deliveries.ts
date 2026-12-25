import type { WebhookMentionReader } from '@dash/integrations-core';
import { z } from 'zod';

import type { DispatchedDelivery } from '#src/connections/contracts/webhook-events.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { MentionRepository } from '#src/mentions/repositories/mentions/mention-repository.ts';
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
  mentions: z.custom<Pick<MentionRepository, 'holders'>>(),
  connections:
    z.custom<Pick<ConnectionRepository, 'connectionsForInstallations'>>(),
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
  private readonly mentions: Pick<MentionRepository, 'holders'>;
  private readonly connections: Pick<
    ConnectionRepository,
    'connectionsForInstallations'
  >;
  private readonly collection: MentionCollection;

  constructor(props: z.input<typeof webhookMentionDeliveriesPropsSchema>) {
    const parsed = webhookMentionDeliveriesPropsSchema.parse(props);
    this.reader = parsed.reader;
    this.payloads = parsed.payloads;
    this.people = parsed.people;
    this.mentions = parsed.mentions;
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
    const named = await this.people.githubPeople({
      logins: written.flatMap(({ mentions }) =>
        mentions.map(({ handle }) => handle),
      ),
    });
    const held = new Map<string, Set<string>>();
    const holders = await this.mentions.holders({
      provider: 'github',
      externalIds: written.map(({ externalId }) => externalId),
    });
    for (const { userId, externalId } of holders) {
      held.set(userId, (held.get(userId) ?? new Set()).add(externalId));
    }
    const unnamed = await this.people.githubPeopleOf({
      userIds: [...held.keys()].filter(
        (userId) => !named.some((person) => person.userId === userId),
      ),
    });
    const people = [...named, ...unnamed].filter(
      (person, index, all) =>
        all.findIndex(({ userId }) => userId === person.userId) === index,
    );
    if (people.length === 0) {
      return 0;
    }

    const connectionId = await this.connectionOf(delivery);
    const now = new Date();
    let stored = 0;
    for (const person of people) {
      const handle = person.login.toLowerCase();
      const holds = held.get(person.userId);
      const collected = await this.collection.collect({
        recipient: { userId: person.userId, connectionId, handle },
        mentions: written.filter(
          ({ externalId, mentions }) =>
            holds?.has(externalId) === true ||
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
    const connections = await this.connections.connectionsForInstallations({
      provider: delivery.provider,
      installationIds: [installationId],
    });
    return connections.get(installationId)?.connectionId ?? null;
  }
}
