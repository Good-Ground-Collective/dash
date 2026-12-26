import type { FastifyRequest } from 'fastify';

import type { ArtifactComments } from '#src/artifacts/repositories/artifact-comments/artifact-comments.ts';
import type { ArtifactTickets } from '#src/artifacts/repositories/artifact-tickets/artifact-tickets.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  objectiveActivityParamsSchema,
  objectiveActivitySchema,
} from '#src/objectives/contracts/objective-activity.ts';
import {
  objectiveDetailParamsSchema,
  objectiveDetailSchema,
} from '#src/objectives/contracts/objective-detail.ts';
import {
  objectiveParamsSchema,
  objectiveResponseSchema,
  objectivesQuerySchema,
  objectivesSchema,
  overlayChangesSchema,
  overlayParamsSchema,
  overlaySchema,
} from '#src/objectives/contracts/objectives.ts';
import {
  orphanParamsSchema,
  orphanResolutionSchema,
  orphanResolvedSchema,
  orphanedObjectivesSchema,
} from '#src/objectives/contracts/orphan-resolution.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { ObjectiveOrphanRepository } from '#src/objectives/repositories/objective-orphans/objective-orphan-repository.ts';
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import {
  type ObjectiveActivity,
  TrackedObjectiveActivity,
} from '#src/objectives/services/objective-activity/objective-activity.ts';
import {
  type ObjectiveDetail,
  StoredObjectiveDetail,
} from '#src/objectives/services/objective-detail/objective-detail.ts';
import {
  type ObjectiveLookup,
  StoredObjectiveLookup,
} from '#src/objectives/services/objective-lookup/objective-lookup.ts';
import {
  type ObjectiveOrphanResolution,
  TrackedObjectiveOrphanResolution,
} from '#src/objectives/services/objective-orphan-resolution/objective-orphan-resolution.ts';
import {
  type ObjectiveOverlays,
  TrackedObjectiveOverlays,
} from '#src/objectives/services/objective-overlays/objective-overlays.ts';
import { ObjectivesAssembly } from '#src/objectives/services/objectives-assembly/objectives-assembly.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { AgentQuestionTickets } from '#src/questions/repositories/agent-question-tickets/agent-question-tickets.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

/**
 * `GET /objectives`, the initiatives and epics of the signed-in person's active workspace read
 * from what the last reconcile stored, `GET /objectives/:id`, which reads one of them,
 * `PATCH /objectives/:id/overlay`, which sets what Dash keeps beside the tracker,
 * `GET /objectives/:id/activity`, which reads what the workspace's agents published and what
 * the person's agents ask for on its tickets, `GET /objectives/:id/detail`, which reads its description and Engineer,
 * and the workspace's orphaned overlays with the route that settles each.
 */
export class ObjectivesRoutes {
  private readonly reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
  private readonly overlayRepository: Pick<
    ObjectiveOverlayRepository,
    'listFor'
  >;
  private readonly overlays: ObjectiveOverlays;
  private readonly orphans: ObjectiveOrphanResolution;
  private readonly activity: ObjectiveActivity;
  private readonly detail: ObjectiveDetail;
  private readonly lookup: ObjectiveLookup;
  private readonly members: SignedInMember;

  constructor(props: {
    reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
    overlayRepository: Pick<ObjectiveOverlayRepository, 'listFor'>;
    overlays: ObjectiveOverlays;
    orphans: ObjectiveOrphanResolution;
    activity: ObjectiveActivity;
    detail: ObjectiveDetail;
    lookup: ObjectiveLookup;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }) {
    this.reader = props.reader;
    this.overlayRepository = props.overlayRepository;
    this.overlays = props.overlays;
    this.orphans = props.orphans;
    this.activity = props.activity;
    this.detail = props.detail;
    this.lookup = props.lookup;
    this.members = new SignedInMember(props);
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/objectives',
      {
        schema: {
          querystring: objectivesQuerySchema,
          response: { 200: objectivesSchema },
        },
      },
      async (request) => {
        const { workspaceId } = await this.member(request);
        const [connections, overlays] = await Promise.all([
          this.reader.recordsFor({ workspaceId }),
          this.overlayRepository.listFor({ workspaceId }),
        ]);
        return ObjectivesAssembly.assemble({
          connections: ObjectivesAssembly.overlaid({ connections, overlays }),
          statuses: request.query.status,
          now: new Date(),
        });
      },
    );

    app.patch(
      '/objectives/:id/overlay',
      {
        config: RouteWrites.browser(),
        schema: {
          params: overlayParamsSchema,
          body: overlayChangesSchema,
          response: { 200: overlaySchema },
        },
      },
      async (request) =>
        this.overlays.edit({
          ...(await this.member(request)),
          id: request.params.id,
          changes: request.body,
        }),
    );

    this.registerObjectiveReads(app);
    this.registerOrphans(app);
  }

  private registerObjectiveReads(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/:id',
      {
        schema: {
          params: objectiveParamsSchema,
          response: { 200: objectiveResponseSchema },
        },
      },
      async (request) =>
        this.lookup.read({
          workspaceId: (await this.member(request)).workspaceId,
          id: request.params.id,
        }),
    );

    app.get(
      '/objectives/:id/activity',
      {
        schema: {
          params: objectiveActivityParamsSchema,
          response: { 200: objectiveActivitySchema },
        },
      },
      async (request) =>
        this.activity.read({
          ...(await this.member(request)),
          id: request.params.id,
        }),
    );

    app.get(
      '/objectives/:id/detail',
      {
        schema: {
          params: objectiveDetailParamsSchema,
          response: { 200: objectiveDetailSchema },
        },
      },
      async (request) =>
        this.detail.read({
          ...(await this.member(request)),
          id: request.params.id,
        }),
    );
  }

  private registerOrphans(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/orphans',
      { schema: { response: { 200: orphanedObjectivesSchema } } },
      async (request) => ({
        orphans: await this.orphans.list({
          workspaceId: (await this.member(request)).workspaceId,
        }),
      }),
    );

    app.post(
      '/objectives/orphans/:nodeId/resolve',
      {
        config: RouteWrites.browser(),
        schema: {
          params: orphanParamsSchema,
          body: orphanResolutionSchema,
          response: { 200: orphanResolvedSchema },
        },
      },
      async (request) =>
        this.orphans.resolve({
          ...(await this.member(request)),
          nodeId: request.params.nodeId,
          resolution: request.body,
        }),
    );
  }

  private async member(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return member;
  }

  /**
   * The routes over the stored objectives and overlays, with the artifacts, comments and questions
   * of the person’s agents.
   */
  static on(props: {
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
    reader: ObjectiveRecordReader;
    overlays: ObjectiveOverlayRepository;
    orphans: ObjectiveOrphanRepository;
    artifacts: ArtifactTickets;
    artifactComments: Pick<ArtifactComments, 'openCounts'>;
    agentQuestions: AgentQuestionTickets;
    thumbnailOrigin: string | null;
    liveEvents: LiveEvents;
  }): ObjectivesRoutes {
    return new ObjectivesRoutes({
      reader: props.reader,
      overlayRepository: props.overlays,
      overlays: new TrackedObjectiveOverlays({
        reader: props.reader,
        overlays: props.overlays,
        liveEvents: props.liveEvents,
      }),
      orphans: new TrackedObjectiveOrphanResolution({
        orphans: props.orphans,
        overlays: props.overlays,
        reader: props.reader,
        liveEvents: props.liveEvents,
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
