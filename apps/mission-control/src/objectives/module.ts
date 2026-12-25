import { DBOS } from '@dbos-inc/dbos-sdk';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import {
  type ArtifactComments,
  DrizzleArtifactComments,
} from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import {
  type ArtifactTickets,
  DrizzleArtifactTickets,
} from '#src/artifacts/repositories/artifact-tickets/artifact-tickets.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import type { GithubProjectFollowListener } from '#src/connections/contracts/github-project-follow-listener.ts';
import type { JiraFollowListener } from '#src/connections/contracts/jira-follow-listener.ts';
import type { WebhookEventHandler } from '#src/connections/contracts/webhook-events.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import { objectiveWebhookEvents } from '#src/objectives/definitions/objective-webhook-events/objective-webhook-events.ts';
import {
  DrizzleObjectiveDependencyReader,
  type ObjectiveDependencyReader,
} from '#src/objectives/repositories/objective-dependencies/objective-dependency-reader.ts';
import {
  type ObjectiveDependencyCycles,
  StoredObjectiveDependencyCycles,
} from '#src/objectives/services/objective-dependency-cycles/objective-dependency-cycles.ts';
import { FieldMappingRoutes } from '#src/objectives/exposures/field-mapping-routes/field-mapping-routes.ts';
import { ObjectiveSyncRoutes } from '#src/objectives/exposures/objective-sync-routes/objective-sync-routes.ts';
import {
  DrizzleObjectiveSyncStateReader,
  type ObjectiveSyncStateReader,
} from '#src/objectives/repositories/objective-sync-states/objective-sync-state-reader.ts';
import { LiveObjectiveSyncAnnouncer } from '#src/objectives/services/objective-sync-announcer/objective-sync-announcer.ts';
import {
  DrizzleFieldMappingRepository,
  type FieldMappingRepository,
} from '#src/objectives/repositories/field-mappings/field-mapping-repository.ts';
import { LiveFieldMappingChangeAnnouncer } from '#src/objectives/services/field-mapping-change-announcer/field-mapping-change-announcer.ts';
import { StoredFieldMappingSettings } from '#src/objectives/services/field-mapping-settings/field-mapping-settings.ts';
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
import {
  type FieldMappingFields,
  TrackedFieldMappingFields,
} from '#src/objectives/services/field-mapping-fields/field-mapping-fields.ts';
import { ObjectiveTracking } from '#src/objectives/services/objective-tracking/objective-tracking.ts';
import { ObjectiveRefreshHandler } from '#src/objectives/services/objective-refresh-handler/objective-refresh-handler.ts';
import { TrackedObjectiveOrphanResolution } from '#src/objectives/services/objective-orphan-resolution/objective-orphan-resolution.ts';
import { TrackedStatusStageOverrides } from '#src/objectives/services/status-stage-overrides/status-stage-overrides.ts';
import { StoredFieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';
import { StoredTicketPriorityMapping } from '#src/objectives/services/ticket-priority-mapping/ticket-priority-mapping.ts';
import { TrackedStatusStageSettings } from '#src/objectives/services/status-stage-settings/status-stage-settings.ts';
import { TrackedObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import { TrackedObjectiveOverlays } from '#src/objectives/services/objective-overlays/objective-overlays.ts';
import {
  type ObjectiveReconcile,
  TrackedObjectiveReconcile,
} from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';
import { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';
import { StoredObjectiveDetail } from '#src/objectives/services/objective-detail/objective-detail.ts';
import { StoredObjectiveLookup } from '#src/objectives/services/objective-lookup/objective-lookup.ts';
import { TrackedObjectiveActivity } from '#src/objectives/services/objective-activity/objective-activity.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import {
  type AgentQuestionTickets,
  DrizzleAgentQuestionTickets,
} from '#src/questions/repositories/agent-question-tickets/agent-question-tickets.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const objectivesModulePropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  authorization: z
    .custom<WorkspaceAuthorization>()
    .describe('Who may change the stages chosen for statuses.'),
  workspaces: z
    .custom<Pick<WorkspaceRepository, 'membership'>>()
    .describe('Who belongs to each workspace.'),
  reader: z.custom<ObjectiveRecordReader>(),
  writer: z.custom<ObjectiveRecordWriter>(),
  syncStates: z
    .custom<ObjectiveSyncStateReader>()
    .describe('Who each connection belongs to and how its last read went.'),
  dependencies: z.custom<ObjectiveDependencyReader>(),
  overlays: z.custom<ObjectiveOverlayRepository>(),
  orphans: z.custom<ObjectiveOrphanRepository>(),
  settings: z.custom<ObjectivesSettingsRepository>(),
  statusStages: z
    .custom<StatusStageRepository>()
    .describe(
      'The statuses each tracker has reported and the stages the workspace chose for them.',
    ),
  fieldMappingRepository: z
    .custom<FieldMappingRepository>()
    .describe(
      'The priority and due date fields and values chosen for each organization and space.',
    ),
  tracking: z
    .custom<ObjectiveTracking>()
    .describe(
      'How each provider’s connections are read, and the pause a rate limit puts on one.',
    ),
  liveEvents: z.custom<LiveEvents>(),
  fieldMapping: z
    .custom<FieldMappingFields>()
    .describe('What a tracker offers to map priority and due date to.'),
  artifacts: z
    .custom<ArtifactTickets>()
    .describe('The artifacts the person’s agents published for tickets.'),
  artifactComments: z.custom<Pick<ArtifactComments, 'openCounts'>>(),
  agentQuestions: z
    .custom<AgentQuestionTickets>()
    .describe('The questions the person’s agents ask about tickets.'),
  thumbnailOrigin: z
    .string()
    .nullable()
    .describe('Where artifact thumbnails are served from, if anywhere.'),
});

/**
 * Objectives: initiatives, epics and tickets read from each GitHub installation and each followed
 * Jira site through its provider's tracker, a reconcile that keeps them fresh, Dash's overlay
 * beside them, a read after each webhook that reports a changed ticket, and `GET /objectives` and
 * `GET /objectives/:id` with `PATCH /objectives/:id/overlay` and `GET /objectives/:id/activity`,
 * `GET /objectives/:id/detail`, the resolve route for orphaned overlays, and `GET`/`PUT
 * /objectives/settings` for the filter the person last chose, and `GET`/`PUT`/`DELETE
 * /objectives/status-stages` for the stages a workspace gives its trackers' statuses, `GET`/`PUT`/
 * `DELETE /objectives/field-mapping` for the priority and due date mapping of each organization
 * and Jira space, `GET /objectives/field-mapping/fields` for the fields a tracker offers to
 * map, and `POST /objectives/:id/sync`, which reads an objective's connection now.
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
  /** Which of an objective's open tickets block each other in a cycle. */
  readonly dependencyCycles: ObjectiveDependencyCycles;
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
      statusStageOverrides: new TrackedStatusStageOverrides({
        statusStages: props.statusStages,
      }),
      ticketPriorities: ObjectivesModule.ticketPriorities(props),
    });
    this.dependencyCycles = new StoredObjectiveDependencyCycles({
      reader: props.reader,
      dependencies: props.dependencies,
    });
    this.workflows = new ObjectiveReconcileWorkflows({
      reconcile: this.reconcile,
      orphans: new TrackedObjectiveOrphans({
        orphans: props.orphans,
      }),
      announcer: new LiveObjectiveSyncAnnouncer({
        liveEvents: props.liveEvents,
        syncStates: props.syncStates,
        pauses: props.tracking.pauses,
      }),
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
    const routes = [
      ObjectivesModule.objectivesRoutes(props),
      new ObjectivesSettingsRoutes({
        settings: props.settings,
        identity: props.identity,
      }),
      ObjectivesModule.statusStageRoutes(props),
      ObjectivesModule.fieldMappingRoutes(props),
      ObjectiveSyncRoutes.on({ ...props, workflows: this.workflows }),
    ];
    this.plugin = async (app) => {
      for (const route of routes) {
        route.register(app);
      }
    };
  }

  /** Reads the workspace's connections after a connect: one never read straight away, the others through the throttled refresh. */
  async connected(props: {
    provider: string;
    workspaceId: string;
  }): Promise<void> {
    await this.workflows.syncWorkspace({ workspaceId: props.workspaceId });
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

  /**
   * How the module reads each provider's tracker: for objectives, and for the fields a tracker
   * offers to map.
   */
  static trackedBy(
    props: Parameters<typeof ObjectiveTracking.on>[0] &
      Parameters<typeof TrackedFieldMappingFields.on>[0],
  ) {
    return {
      tracking: ObjectiveTracking.on(props),
      fieldMapping: TrackedFieldMappingFields.on(props),
    };
  }

  /**
   * The repositories the module keeps in `database` that nothing else reads: the blocked-by edges,
   * each connection's sync state, the orphaned overlays, each person's chosen filter, the stages
   * chosen for statuses and the priority and due date mapping. It reads the artifacts, comments
   * and questions of the person's agents from the same database, with thumbnails served from
   * `config`'s artifact origin when there is one.
   */
  static storedIn(props: {
    database: Database;
    config?: { artifactStorage: { origin: string } | null };
  }) {
    const { database } = props;
    return {
      dependencies: new DrizzleObjectiveDependencyReader({ database }),
      syncStates: new DrizzleObjectiveSyncStateReader({ database }),
      orphans: new DrizzleObjectiveOrphanRepository(props),
      settings: new DrizzleObjectivesSettingsRepository(props),
      statusStages: new DrizzleStatusStageRepository(props),
      fieldMappingRepository: new DrizzleFieldMappingRepository({ database }),
      artifacts: new DrizzleArtifactTickets({ database }),
      artifactComments: new DrizzleArtifactComments({ database }),
      agentQuestions: new DrizzleAgentQuestionTickets({ database }),
      thumbnailOrigin: props.config?.artifactStorage?.origin ?? null,
    };
  }

  private static ticketPriorities(
    props: z.output<typeof objectivesModulePropsSchema>,
  ): StoredTicketPriorityMapping {
    const fieldMappings = props.fieldMappingRepository;
    return new StoredTicketPriorityMapping({
      fieldMappings,
      resolver: new StoredFieldMappingResolver({ fieldMappings }),
    });
  }

  private static fieldMappingRoutes(
    props: z.output<typeof objectivesModulePropsSchema>,
  ): FieldMappingRoutes {
    return new FieldMappingRoutes({
      fields: props.fieldMapping,
      settings: new StoredFieldMappingSettings({
        fieldMappings: props.fieldMappingRepository,
        announcer: new LiveFieldMappingChangeAnnouncer({
          liveEvents: props.liveEvents,
        }),
      }),
      identity: props.identity,
      workspaces: props.workspaces,
    });
  }

  private static statusStageRoutes(
    props: z.output<typeof objectivesModulePropsSchema>,
  ): StatusStageRoutes {
    return new StatusStageRoutes({
      settings: new TrackedStatusStageSettings({
        statusStages: props.statusStages,
        liveEvents: props.liveEvents,
      }),
      identity: props.identity,
      workspaces: props.workspaces,
      authorization: props.authorization,
    });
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
      }),
      activity: new TrackedObjectiveActivity({
        reader: props.reader,
        artifacts: props.artifacts,
        comments: props.artifactComments,
        questions: props.agentQuestions,
        thumbnailOrigin: props.thumbnailOrigin,
      }),
      detail: new StoredObjectiveDetail({ reader: props.reader }),
      lookup: new StoredObjectiveLookup({
        reader: props.reader,
        overlayRepository: props.overlays,
      }),
      identity: props.identity,
      workspaces: props.workspaces,
    });
  }
}
