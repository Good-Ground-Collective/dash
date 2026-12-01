import {
  type IntegrationRegistry,
  taskTrackerCapability,
} from '@dash/integrations-core';
import { DBOS } from '@dbos-inc/dbos-sdk';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import type { GithubProjectFollowListener } from '#src/connections/contracts/github-project-follow-listener.ts';
import type { JiraFollowListener } from '#src/connections/contracts/jira-follow-listener.ts';
import type { WebhookEventHandler } from '#src/connections/contracts/webhook-events.ts';
import type { GithubProjectFollowReader } from '#src/connections/repositories/github-project-follows/github-project-follow-repository.ts';
import type { ProjectsTokenVault } from '#src/connections/services/projects-token-vault/projects-token-vault.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import { objectiveWebhookEvents } from '#src/objectives/definitions/objective-webhook-events/objective-webhook-events.ts';
import { ObjectivesRoutes } from '#src/objectives/exposures/objectives-routes/objectives-routes.ts';
import type { ObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';
import { ObjectivesSettingsRoutes } from '#src/objectives/exposures/objectives-settings-routes/objectives-settings-routes.ts';
import { DrizzleObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';
import { DrizzleObjectivesSettingsRepository } from '#src/objectives/repositories/objectives-settings/objectives-settings-repository.ts';
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import type { ObjectivesSettingsRepository } from '#src/objectives/repositories/objectives-settings/objectives-settings-repository.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { ObjectiveRecordWriter } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import type { ObjectiveAttention } from '#src/objectives/services/objective-attention/objective-attention.ts';
import { ObjectiveRefreshHandler } from '#src/objectives/services/objective-refresh-handler/objective-refresh-handler.ts';
import { TrackedObjectiveOrphanResolution } from '#src/objectives/services/objective-orphan-resolution/objective-orphan-resolution.ts';
import { TrackedObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import { TrackedObjectiveOverlays } from '#src/objectives/services/objective-overlays/objective-overlays.ts';
import {
  type ObjectiveReconcile,
  TrackedObjectiveReconcile,
} from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';
import { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const objectivesModulePropsSchema = z.object({
  registry: z.custom<IntegrationRegistry>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  reader: z.custom<ObjectiveRecordReader>(),
  writer: z.custom<ObjectiveRecordWriter>(),
  overlays: z.custom<ObjectiveOverlayRepository>(),
  orphans: z.custom<ObjectiveOrphanRepository>(),
  settings: z.custom<ObjectivesSettingsRepository>(),
  attention: z.custom<ObjectiveAttention>(),
  projectsTokens: z
    .custom<Pick<ProjectsTokenVault, 'open'>>()
    .nullable()
    .default(null)
    .describe(
      'Opens the Projects token of a personal-account connection. Null leaves personal accounts unreadable.',
    ),
  githubProjectFollows: z
    .custom<GithubProjectFollowReader>()
    .nullable()
    .default(null)
    .describe(
      'The GitHub Projects followed on each connection. A connection that follows none reads its most recently updated Projects; null reads those for every connection.',
    ),
  liveEvents: z.custom<LiveEvents>(),
});

/**
 * Objectives: initiatives, epics and tickets read from each owned connection's tracker
 * through `taskTrackerCapability`, a reconcile that keeps them fresh, Dash's overlay beside
 * them, a read after each webhook that reports a changed ticket, and `GET /objectives` with `PATCH /objectives/:id/overlay`, the resolve route for orphaned overlays, and `GET`/`PUT /objectives/settings` for the filter the person last chose.
 */
export class ObjectivesModule
  implements
    HttpModule,
    WorkflowModule,
    ConnectListener,
    JiraFollowListener,
    GithubProjectFollowListener
{
  readonly plugin: FastifyPluginAsyncZod;
  readonly reconcile: ObjectiveReconcile;
  /** The provider webhooks that make a connection's objectives read again soon. The composition root registers them with the webhook events. */
  readonly webhookHandlers: readonly WebhookEventHandler[];
  private readonly workflows: ObjectiveReconcileWorkflows;

  constructor(input: z.input<typeof objectivesModulePropsSchema>) {
    const props = objectivesModulePropsSchema.parse(input);
    this.reconcile = new TrackedObjectiveReconcile({
      trackers: props.registry
        .offering(taskTrackerCapability)
        .map(({ integration, implementation }) => ({
          provider: integration.provider,
          tracker: implementation,
        })),
      reader: props.reader,
      writer: props.writer,
      attention: props.attention,
      projectsTokens: props.projectsTokens,
      projectFollows: props.githubProjectFollows,
    });
    this.workflows = new ObjectiveReconcileWorkflows({
      reconcile: this.reconcile,
      orphans: new TrackedObjectiveOrphans({
        orphans: props.orphans,
        attention: props.attention,
      }),
      liveEvents: props.liveEvents,
    });
    this.webhookHandlers = objectiveWebhookEvents.map(
      ({ provider, event, actions }) =>
        new ObjectiveRefreshHandler({
          provider,
          event,
          actions,
          reconcile: this.reconcile,
          workflows: this.workflows,
        }),
    );
    const routes = new ObjectivesRoutes({
      reader: props.reader,
      overlayRepository: props.overlays,
      overlays: new TrackedObjectiveOverlays({
        reader: props.reader,
        overlays: props.overlays,
      }),
      orphans: new TrackedObjectiveOrphanResolution({
        orphans: props.orphans,
        overlays: props.overlays,
        reader: props.reader,
        attention: props.attention,
      }),
      identity: props.identity,
    });
    const settingsRoutes = new ObjectivesSettingsRoutes({
      settings: props.settings,
      identity: props.identity,
    });
    this.plugin = async (app) => {
      routes.register(app);
      settingsRoutes.register(app);
    };
  }

  async connected(props: { provider: string; userId: string }): Promise<void> {
    await this.workflows.syncPerson({ userId: props.userId });
  }

  /** Asks for a fresh read of the site or connection after its follows changed, through the same throttled refresh a changed ticket causes on GitHub: at most one read every five minutes. */
  async followsChanged(props: { connectionId: string }): Promise<void> {
    await this.workflows.requestRefresh({ connectionId: props.connectionId });
  }

  /** Runs inside the workflow that reinstated the connection. */
  async reinstated(props: {
    provider: string;
    installationId: string;
  }): Promise<void> {
    const connectionId = await DBOS.runStep(
      () => this.reconcile.connectionIdOf(props),
      { name: 'objectiveReinstatedConnection' },
    );
    if (connectionId !== null) {
      await this.workflows.syncConnection({ connectionId });
    }
  }

  async activate(): Promise<void> {
    await this.workflows.activate();
  }

  registerWorkflows(): void {
    this.workflows.registerWorkflows();
  }

  /** The repositories the module keeps in `database` that nothing else reads: the orphaned overlays and each person's chosen filter. */
  static storedIn(props: { database: Database }) {
    return {
      orphans: new DrizzleObjectiveOrphanRepository(props),
      settings: new DrizzleObjectivesSettingsRepository(props),
    };
  }
}
