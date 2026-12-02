import {
  guestMentionsCapability,
  type IntegrationRegistry,
  siteMentionsCapability,
  webhookMentionsCapability,
} from '@dash/integrations-core';
import { z } from 'zod';

import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import {
  DrizzleRateLimitPauseRepository,
  type RateLimitPauseRepository,
} from '#src/connections/repositories/rate-limit-pauses/rate-limit-pause-repository.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { WebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { mentionWebhookEvents } from '#src/mentions/definitions/mention-events/mention-events.ts';
import {
  DrizzleMentionRecipientRepository,
  type MentionRecipientRepository,
} from '#src/mentions/repositories/mention-recipients/mention-recipient-repository.ts';
import {
  DrizzleMentionSyncRepository,
  type MentionSyncRepository,
} from '#src/mentions/repositories/mention-sync/mention-sync-repository.ts';
import {
  DrizzleMentionRepository,
  type MentionRepository,
} from '#src/mentions/repositories/mentions/mention-repository.ts';
import {
  DrizzleWebhookPayloadRepository,
  type WebhookPayloadRepository,
} from '#src/mentions/repositories/webhook-payloads/webhook-payload-repository.ts';
import {
  type MentionCollection,
  StoringMentionCollection,
} from '#src/mentions/services/mention-collection/mention-collection.ts';
import { WebhookMentionDeliveries } from '#src/mentions/services/mention-deliveries/mention-deliveries.ts';
import { RuledMentionNoiseFilter } from '#src/mentions/services/mention-noise-filter/mention-noise-filter.ts';
import { TrackedMentionSync } from '#src/mentions/services/mention-sync/mention-sync.ts';
import { MentionWebhookHandler } from '#src/mentions/services/mention-webhook-handler/mention-webhook-handler.ts';
import { MentionWorkflows } from '#src/mentions/services/mention-workflows/mention-workflows.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const mentionsModulePropsSchema = z.object({
  registry: z.custom<IntegrationRegistry>(),
  githubVault: z
    .custom<Pick<GithubGuestVault, 'open'>>()
    .nullable()
    .describe('Null when GitHub guest tokens are off.'),
  jiraVault: z
    .custom<Pick<JiraSiteVault, 'open'>>()
    .nullable()
    .describe('Null when Jira tokens are off.'),
  mentions: z.custom<MentionRepository>(),
  targets: z.custom<MentionSyncRepository>(),
  pauses: z.custom<RateLimitPauseRepository>(),
  payloads: z.custom<WebhookPayloadRepository>(),
  people: z.custom<MentionRecipientRepository>(),
  connections: z.custom<Pick<ConnectionRepository, 'connectionIdsFor'>>(),
  webhookEvents: z.custom<WebhookEventRegistry>(),
});

/**
 * Collects the GitHub and Jira text that names a person and keeps what survives the noise
 * rules, for the classifier to judge. GitHub reaches it two ways: webhook deliveries of
 * installations Dash owns, and a read every 10 minutes of each guest organization and Jira
 * site. Nothing collected here is shown to anyone.
 */
export class MentionsModule implements WorkflowModule {
  readonly collection: MentionCollection;
  private readonly workflows: MentionWorkflows;

  constructor(input: z.input<typeof mentionsModulePropsSchema>) {
    const props = mentionsModulePropsSchema.parse(input);
    this.collection = new StoringMentionCollection({
      filter: new RuledMentionNoiseFilter(),
      mentions: props.mentions,
    });
    this.workflows = new MentionWorkflows({
      sync: new TrackedMentionSync({
        githubReader: MentionsModule.github(props.registry),
        githubVault: props.githubVault,
        jiraReader: MentionsModule.jira(props.registry),
        jiraVault: props.jiraVault,
        targets: props.targets,
        pauses: props.pauses,
        collection: this.collection,
      }),
    });

    const deliveries = new WebhookMentionDeliveries({
      reader:
        props.registry
          .offering(webhookMentionsCapability)
          .find(({ integration }) => integration.provider === 'github')
          ?.implementation ?? null,
      payloads: props.payloads,
      people: props.people,
      mentions: props.mentions,
      connections: props.connections,
      collection: this.collection,
    });
    for (const { event, actions } of mentionWebhookEvents) {
      props.webhookEvents.register(
        new MentionWebhookHandler({ event, actions, deliveries }),
      );
    }
  }

  async activate(): Promise<void> {
    await this.workflows.activate();
  }

  registerWorkflows(): void {
    this.workflows.registerWorkflows();
  }

  /** Wires the module from what the composition root already holds. */
  static on(props: {
    database: Database;
    integrations: { registry: IntegrationRegistry };
    vaults: {
      githubGuests: Pick<GithubGuestVault, 'open'> | null;
      jiraSites: Pick<JiraSiteVault, 'open'> | null;
    };
    connections: Pick<ConnectionRepository, 'connectionIdsFor'>;
    webhookEvents: WebhookEventRegistry;
  }): MentionsModule {
    const { database } = props;
    return new MentionsModule({
      registry: props.integrations.registry,
      githubVault: props.vaults.githubGuests,
      jiraVault: props.vaults.jiraSites,
      mentions: new DrizzleMentionRepository({ database }),
      targets: new DrizzleMentionSyncRepository({ database }),
      pauses: new DrizzleRateLimitPauseRepository({ database }),
      payloads: new DrizzleWebhookPayloadRepository({ database }),
      people: new DrizzleMentionRecipientRepository({ database }),
      connections: props.connections,
      webhookEvents: props.webhookEvents,
    });
  }

  private static github(registry: IntegrationRegistry) {
    return (
      registry
        .offering(guestMentionsCapability)
        .find(({ integration }) => integration.provider === 'github')
        ?.implementation ?? null
    );
  }

  private static jira(registry: IntegrationRegistry) {
    return (
      registry
        .offering(siteMentionsCapability)
        .find(({ integration }) => integration.provider === 'jira')
        ?.implementation ?? null
    );
  }
}
