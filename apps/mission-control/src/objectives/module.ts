import { DBOS } from '@dbos-inc/dbos-sdk';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import type { GithubProjectFollowListener } from '#src/connections/contracts/github-project-follow-listener.ts';
import type { JiraFollowListener } from '#src/connections/contracts/jira-follow-listener.ts';
import type { WebhookEventHandler } from '#src/connections/contracts/webhook-events.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import { objectiveWebhookEvents } from '#src/objectives/definitions/objective-webhook-events/objective-webhook-events.ts';
import { ObjectivesRoutes } from '#src/objectives/exposures/objectives-routes/objectives-routes.ts';
import type { ObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';
import { StatusStageRoutes } from '#src/objectives/exposures/status-stage-routes/status-stage-routes.ts';
import { ObjectivesSettingsRoutes } from '#src/objectives/exposures/objectives-settings-routes/objectives-settings-routes.ts';
import { DrizzleObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';
import { DrizzleObjectivesSettingsRepository } from '#src/objectives/repositories/objectives-settings/objectives-settings-repository.ts';
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import {
  DrizzleStatusStageRepository,
  type StatusStageRepository,
} from '#src/objectives/repositories/status-stages/status-stage-repository.ts';
import type { ObjectivesSettingsRepository } from '#src/objectives/repositories/objectives-settings/objectives-settings-repository.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { ObjectiveRecordWriter } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import type { ObjectiveAttention } from '#src/objectives/services/objective-attention/objective-attention.ts';
import type { ObjectiveTracking } from '#src/objectives/services/objective-tracking/objective-tracking.ts';
import { ObjectiveRefreshHandler } from '#src/objectives/services/objective-refresh-handler/objective-refresh-handler.ts';
import { TrackedObjectiveOrphanResolution } from '#src/objectives/services/objective-orphan-resolution/objective-orphan-resolution.ts';
import { TrackedStatusStageOverrides } from '#src/objectives/services/status-stage-overrides/status-stage-overrides.ts';
import { TrackedStatusStageSettings } from '#src/objectives/services/status-stage-settings/status-stage-settings.ts';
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
  identity: z.custom<Pick<Identity, 'session'>>(),
  reader: z.custom<ObjectiveRecordReader>(),
  writer: z.custom<ObjectiveRecordWriter>(),
  overlays: z.custom<ObjectiveOverlayRepository>(),
  orphans: z.custom<ObjectiveOrphanRepository>(),
  settings: z.custom<ObjectivesSettingsRepository>(),
  statusStages: z
    .custom<StatusStageRepository>()
    .describe(
      'The statuses each tracker has reported and the stages their owners chose for them.',
    ),
  attention: z.custom<ObjectiveAttention>(),
  tracking: z
    .custom<ObjectiveTracking>()
    .describe(
      'How each provider’s connections are read, and the pause a rate limit puts on one.',
    ),
  liveEvents: z.custom<LiveEvents>(),
});

/**
 * Objectives: initiatives, epics and tickets read from each GitHub installation and each followed Jira site
 * through its provider's tracker, a reconcile that keeps them fresh, Dash's overlay beside
 * them, a read after each webhook that reports a changed ticket, and `GET /objectives` with `PATCH /objectives/:id/overlay`, the resolve route for orphaned overlays, and `GET`/`PUT /objectives/settings` for the filter the person last chose, and `GET`/`PUT`/`DELETE /objectives/status-stages` for the stages a person gives their trackers' statuses.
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
      trackers: props.tracking.trackers,
      pauses: props.tracking.pauses,
      reader: props.reader,
      writer: props.writer,
      attention: props.attention,
      statusStageOverrides: new TrackedStatusStageOverrides({
        statusStages: props.statusStages,
      }),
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
    const routes = ObjectivesModule.objectivesRoutes(props);
    const settingsRoutes = new ObjectivesSettingsRoutes({
      settings: props.settings,
      identity: props.identity,
    });
    const statusStageRoutes = new StatusStageRoutes({
      settings: new TrackedStatusStageSettings({
        statusStages: props.statusStages,
        liveEvents: props.liveEvents,
      }),
      identity: props.identity,
    });
    this.plugin = async (app) => {
      routes.register(app);
      settingsRoutes.register(app);
      statusStageRoutes.register(app);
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

  /** The repositories the module keeps in `database` that nothing else reads: the orphaned overlays, each person's chosen filter and the stages chosen for statuses. */
  static storedIn(props: { database: Database }) {
    return {
      orphans: new DrizzleObjectiveOrphanRepository(props),
      settings: new DrizzleObjectivesSettingsRepository(props),
      statusStages: new DrizzleStatusStageRepository(props),
    };
  }

  private static objectivesRoutes(
    props: z.output<typeof objectivesModulePropsSchema>,
  ): ObjectivesRoutes {
    return new ObjectivesRoutes({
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
  }
}
