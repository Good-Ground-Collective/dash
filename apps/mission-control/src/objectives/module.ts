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
import {
  DrizzleViewerTimeZoneReader,
  type ViewerTimeZoneReader,
} from '#src/auth/repositories/viewer-time-zones/viewer-time-zone-reader.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import type { GithubProjectFollowListener } from '#src/connections/contracts/github-project-follow-listener.ts';
import type { JiraFollowListener } from '#src/connections/contracts/jira-follow-listener.ts';
import {
  DrizzleJiraSiteWebhookRepository,
  type JiraSiteWebhookRepository,
} from '#src/connections/repositories/jira-site-webhooks/jira-site-webhook-repository.ts';
import type { WebhookEventHandler } from '#src/connections/contracts/webhook-events.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  jiraObjectiveWebhookEvents,
  objectiveWebhookEvents,
} from '#src/objectives/definitions/objective-webhook-events/objective-webhook-events.ts';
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
import { ObjectiveAttentionRoutes } from '#src/objectives/exposures/objective-attention-routes/objective-attention-routes.ts';
import { ObjectivesRoutes } from '#src/objectives/exposures/objectives-routes/objectives-routes.ts';
import type { ObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';
import {
  TrackerMappingRoutes,
  type TrackerMappingStores,
} from '#src/objectives/exposures/tracker-mapping-routes/tracker-mapping-routes.ts';
import { StatusStageRoutes } from '#src/objectives/exposures/status-stage-routes/status-stage-routes.ts';
import { ObjectivesSettingsRoutes } from '#src/objectives/exposures/objectives-settings-routes/objectives-settings-routes.ts';
import { DrizzleObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';
import {
  DrizzleTrackerMappedRowRepository,
  type TrackerMappedRowRepository,
} from '#src/objectives/repositories/tracker-mapped-rows/tracker-mapped-row-repository.ts';
import {
  DrizzleTrackerMappingRepository,
  type TrackerMappingRepository,
} from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import { TrackedMappingApplier } from '#src/objectives/services/tracker-mapping-applier/mapping-applier.ts';
import { DrizzleObjectivesSettingsRepository } from '#src/objectives/repositories/objectives-settings/objectives-settings-repository.ts';
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import type { ObjectivesSettingsRepository } from '#src/objectives/repositories/objectives-settings/objectives-settings-repository.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { ObjectiveRecordWriter } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import {
  type FieldMappingFields,
  TrackedFieldMappingFields,
} from '#src/objectives/services/field-mapping-fields/field-mapping-fields.ts';
import { ObjectiveTracking } from '#src/objectives/services/objective-tracking/objective-tracking.ts';
import { JiraObjectiveRefreshHandler } from '#src/objectives/services/jira-objective-refresh-handler/jira-objective-refresh-handler.ts';
import { ObjectiveRefreshHandler } from '#src/objectives/services/objective-refresh-handler/objective-refresh-handler.ts';
import { StoredFieldMappingResolver } from '#src/objectives/services/field-mapping-resolver/field-mapping-resolver.ts';
import { StoredTicketPriorityMapping } from '#src/objectives/services/ticket-priority-mapping/ticket-priority-mapping.ts';
import { TrackedObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import {
  type ObjectiveReconcile,
  TrackedObjectiveReconcile,
} from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';
import { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';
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
    .describe(
      'Which workspace each connection belongs to and how its last read went.',
    ),
  dependencies: z.custom<ObjectiveDependencyReader>(),
  jiraSiteWebhooks: z
    .custom<Pick<JiraSiteWebhookRepository, 'findByHook'>>()
    .describe('Which workspace and Jira site each Jira webhook belongs to.'),
  overlays: z.custom<ObjectiveOverlayRepository>(),
  timeZones: z.custom<ViewerTimeZoneReader>(),
  orphans: z.custom<ObjectiveOrphanRepository>(),
  settings: z.custom<ObjectivesSettingsRepository>(),
  fieldMappingRepository: z
    .custom<FieldMappingRepository>()
    .describe(
      'The priority and due date fields and values chosen for each organization and space.',
    ),
  trackerMappings: z
    .custom<TrackerMappingRepository>()
    .describe('The stages each workspace mapped tracker values to.'),
  mappedRows: z
    .custom<TrackerMappedRowRepository>()
    .describe('The stored rows a mapping change restages.'),
  mappingStores: z.custom<TrackerMappingStores>(),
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
    .describe('The artifacts agents published for tickets in a workspace.'),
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
 * `GET /objectives/:id/detail`, `GET /objectives/:id/attention`, the resolve route for orphaned
 * overlays, and `GET`/`PUT /objectives/settings` for the filter the person last chose, and
 * `GET`/`PUT`/`DELETE /objectives/status-stages`, which lists no status, `GET`/`PUT`/
 * `DELETE /objectives/field-mapping` for the priority and due date mapping of each organization
 * and Jira space, `GET /objectives/field-mapping/fields` for the fields a tracker offers to
 * map, the workspace's mappings under `/objectives/mappings`, and
 * `POST /objectives/:id/sync`, which reads an objective's connection now.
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
    const applier = new TrackedMappingApplier({
      mappings: props.trackerMappings,
      rows: props.mappedRows,
    });
    this.reconcile = new TrackedObjectiveReconcile({
      trackers: props.tracking.trackers,
      pauses: props.tracking.pauses,
      reader: props.reader,
      writer: props.writer,
      ticketPriorities: ObjectivesModule.ticketPriorities(props),
      stages: applier,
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
    this.webhookHandlers = this.refreshHandlers(props.jiraSiteWebhooks);
    const routes = [
      ObjectivesRoutes.on(props),
      new ObjectivesSettingsRoutes({
        settings: props.settings,
        identity: props.identity,
      }),
      new StatusStageRoutes(props),
      FieldMappingRoutes.on(props),
      TrackerMappingRoutes.on({ ...props, applier }),
      ObjectiveAttentionRoutes.on(props),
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

  private refreshHandlers(
    jiraSiteWebhooks: Pick<JiraSiteWebhookRepository, 'findByHook'>,
  ): WebhookEventHandler[] {
    const shared = { reconcile: this.reconcile, workflows: this.workflows };
    return [
      ...objectiveWebhookEvents.map(
        (subscribed) =>
          new ObjectiveRefreshHandler({ ...subscribed, ...shared }),
      ),
      ...jiraObjectiveWebhookEvents.map(
        (event) =>
          new JiraObjectiveRefreshHandler({
            event,
            webhooks: jiraSiteWebhooks,
            ...shared,
          }),
      ),
    ];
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
   * each connection's sync state, each person's chosen filter and the priority, due date and
   * status mappings. It reads each Jira webhook's workspace and site from connections. It keeps
   * the orphaned overlays there too, which needs-you-diagnostics also reads. It reads each
   * person's time zone from auth's `user` table. It reads the workspace's artifacts and their
   * comments, and the questions of the person's agents, from the same database, with thumbnails
   * served from `config`'s artifact origin when there is one.
   */
  static storedIn(props: {
    database: Database;
    config?: { artifactStorage: { origin: string } | null };
  }) {
    const { database } = props;
    return {
      dependencies: new DrizzleObjectiveDependencyReader({ database }),
      jiraSiteWebhooks: new DrizzleJiraSiteWebhookRepository({ database }),
      timeZones: new DrizzleViewerTimeZoneReader({ database }),
      syncStates: new DrizzleObjectiveSyncStateReader({ database }),
      orphans: new DrizzleObjectiveOrphanRepository(props),
      settings: new DrizzleObjectivesSettingsRepository(props),
      fieldMappingRepository: new DrizzleFieldMappingRepository({ database }),
      trackerMappings: new DrizzleTrackerMappingRepository({ database }),
      mappedRows: new DrizzleTrackerMappedRowRepository(),
      mappingStores: TrackerMappingRoutes.storedIn(props),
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
}
