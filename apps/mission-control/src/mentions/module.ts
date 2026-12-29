import {
  guestMentionsCapability,
  type IntegrationRegistry,
  siteMentionsCapability,
  webhookMentionsCapability,
} from '@dash/integrations-core';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import {
  DrizzleOwnerTimeZoneReader,
  type OwnerTimeZoneReader,
} from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import {
  DrizzleRateLimitPauseRepository,
  type RateLimitPauseRepository,
} from '#src/connections/repositories/rate-limit-pauses/rate-limit-pause-repository.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { JiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import type { WebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { MentionRoutes } from '#src/mentions/exposures/mention-routes/mention-routes.ts';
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
  DrizzleMentionSpendRepository,
  type MentionSpendRepository,
} from '#src/mentions/repositories/mention-spend/mention-spend-repository.ts';
import {
  DrizzleMentionVerdictRepository,
  type MentionVerdictRepository,
} from '#src/mentions/repositories/mention-verdicts/mention-verdict-repository.ts';
import {
  DrizzleWebhookPayloadRepository,
  type WebhookPayloadRepository,
} from '#src/mentions/repositories/webhook-payloads/webhook-payload-repository.ts';
import {
  type MentionCollection,
  StoringMentionCollection,
} from '#src/mentions/services/mention-collection/mention-collection.ts';
import type { MentionAttention } from '#src/mentions/services/mention-attention/mention-attention.ts';
import {
  type MentionBudget,
  SpendMentionBudget,
} from '#src/mentions/services/mention-budget/mention-budget.ts';
import { DecidingMentionClassification } from '#src/mentions/services/mention-classification/mention-classification.ts';
import { MentionClassificationWorkflows } from '#src/mentions/services/mention-classification-workflows/mention-classification-workflows.ts';
import {
  type MentionClassifier,
  OpenAiMentionClassifier,
} from '#src/mentions/services/mention-classifier/mention-classifier.ts';
import { CheckingMentionVerdictReview } from '#src/mentions/services/mention-verdict-review/mention-verdict-review.ts';
import { WebhookMentionDeliveries } from '#src/mentions/services/mention-deliveries/mention-deliveries.ts';
import { RuledMentionNoiseFilter } from '#src/mentions/services/mention-noise-filter/mention-noise-filter.ts';
import { DbosMentionSpendRetention } from '#src/mentions/services/mention-spend-retention/mention-spend-retention.ts';
import { TrackedMentionSync } from '#src/mentions/services/mention-sync/mention-sync.ts';
import { MentionWebhookHandler } from '#src/mentions/services/mention-webhook-handler/mention-webhook-handler.ts';
import { MentionWorkflows } from '#src/mentions/services/mention-workflows/mention-workflows.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { MentionSettings } from '#src/platform/definitions/config/mention-environment.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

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
  connections:
    z.custom<Pick<ConnectionRepository, 'connectionsForInstallations'>>(),
  webhookEvents: z.custom<WebhookEventRegistry>(),
  verdicts: z.custom<MentionVerdictRepository>(),
  spend: z.custom<MentionSpendRepository>(),
  attention: z.custom<MentionAttention>(),
  classifier: z
    .custom<MentionClassifier>()
    .nullable()
    .describe('Null while there is no OpenAI key, so nothing is judged.'),
  budget: z
    .custom<MentionBudget>()
    .nullable()
    .describe('Null while there is no OpenAI key and so no budget.'),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership' | 'ids'>>(),
});

/**
 * Collects the GitHub and Jira text that names a person, keeps what survives the noise
 * rules, and judges it with OpenAI's Decisions API. GitHub reaches it two ways: webhook
 * deliveries of installations Dash owns, and a read every 10 minutes of each guest
 * organization and Jira site. A mention the classifier judges to ask something of the person
 * becomes a Needs you item; one it cannot judge is shown too. Each mention belongs to the
 * workspace of the connection that read it. `GET /mentions/filtered` lets
 * the person check what was left out and overrule it, and `GET /mentions/classification`
 * says where the month's budget for judging stands. The spend behind it is pruned daily.
 */
export class MentionsModule implements HttpModule, WorkflowModule {
  readonly collection: MentionCollection;
  readonly plugin: FastifyPluginAsyncZod;
  private readonly workflows: MentionWorkflows;
  private readonly classificationWorkflows: MentionClassificationWorkflows;
  private readonly retention: DbosMentionSpendRetention;

  constructor(input: z.input<typeof mentionsModulePropsSchema>) {
    const props = mentionsModulePropsSchema.parse(input);
    this.collection = new StoringMentionCollection({
      filter: new RuledMentionNoiseFilter(),
      mentions: props.mentions,
      attention: props.attention,
    });
    const classification = new DecidingMentionClassification({
      mentions: props.mentions,
      verdicts: props.verdicts,
      spend: props.spend,
      attention: props.attention,
      workspaces: props.workspaces,
      classifier: props.classifier,
      budget: props.budget,
    });
    this.classificationWorkflows = new MentionClassificationWorkflows({
      classification,
    });
    this.retention = new DbosMentionSpendRetention(props);
    const routes = new MentionRoutes({
      review: new CheckingMentionVerdictReview({
        verdicts: props.verdicts,
        classification,
        mentions: props.mentions,
      }),
      budget: props.budget,
      ownerTimeZone: props.ownerTimeZone,
      identity: props.identity,
      workspaces: props.workspaces,
    });
    this.plugin = async (app) => {
      routes.register(app);
    };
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

    this.registerWebhookHandlers(props);
  }

  async activate(): Promise<void> {
    await this.retention.activate();
    await this.workflows.activate();
    await this.classificationWorkflows.activate();
  }

  registerWorkflows(): void {
    this.retention.registerWorkflows();
    this.workflows.registerWorkflows();
    this.classificationWorkflows.registerWorkflows();
  }

  private registerWebhookHandlers(
    props: z.output<typeof mentionsModulePropsSchema>,
  ): void {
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

  /** Wires the module from what the composition root already holds. */
  static on(props: {
    database: Database;
    integrations: { registry: IntegrationRegistry };
    vaults: {
      githubGuests: Pick<GithubGuestVault, 'open'> | null;
      jiraSites: Pick<JiraSiteVault, 'open'> | null;
    };
    connections: Pick<ConnectionRepository, 'connectionsForInstallations'>;
    webhookEvents: WebhookEventRegistry;
    attention: MentionAttention;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership' | 'ids'>;
    workspaceTimeZones: WorkspaceTimeZoneReader;
    workspaceSettings: Pick<WorkspaceSettings, 'effective'>;
    settings: MentionSettings | null;
  }): MentionsModule {
    const { database } = props;
    const spend = new DrizzleMentionSpendRepository({ database });
    const ownerTimeZone = new DrizzleOwnerTimeZoneReader({ database });
    const classifier =
      props.settings === null
        ? null
        : OpenAiMentionClassifier.fromSettings(props.settings);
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
      verdicts: new DrizzleMentionVerdictRepository({ database }),
      spend,
      attention: props.attention,
      classifier,
      budget:
        props.settings === null || classifier === null
          ? null
          : new SpendMentionBudget({
              spend,
              timeZones: props.workspaceTimeZones,
              workspaceSettings: props.workspaceSettings,
              worstCaseMicroUsd: classifier.worstCaseCostMicroUsd(),
            }),
      ownerTimeZone,
      workspaceTimeZones: props.workspaceTimeZones,
      identity: props.identity,
      workspaces: props.workspaces,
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
