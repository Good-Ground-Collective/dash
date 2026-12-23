import type { FastifyRequest } from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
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
import type { ObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { ObjectiveActivity } from '#src/objectives/services/objective-activity/objective-activity.ts';
import type { ObjectiveDetail } from '#src/objectives/services/objective-detail/objective-detail.ts';
import type { ObjectiveLookup } from '#src/objectives/services/objective-lookup/objective-lookup.ts';
import type { ObjectiveOrphanResolution } from '#src/objectives/services/objective-orphan-resolution/objective-orphan-resolution.ts';
import type { ObjectiveOverlays } from '#src/objectives/services/objective-overlays/objective-overlays.ts';
import { ObjectivesAssembly } from '#src/objectives/services/objectives-assembly/objectives-assembly.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

/**
 * `GET /objectives`, the signed-in person's initiatives and epics read from what the last
 * reconcile stored, `GET /objectives/:id`, which reads one of them, `PATCH /objectives/:id/overlay`, which sets what Dash keeps beside
 * the tracker, `GET /objectives/:id/activity`, which reads what the person's agents
 * published and ask for on its tickets, `GET /objectives/:id/detail`, which reads its
 * description and Engineer, and the person's orphaned overlays with the route
 * that settles each.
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
  private readonly person: SignedInPerson;

  constructor(props: {
    reader: Pick<ObjectiveRecordReader, 'recordsFor'>;
    overlayRepository: Pick<ObjectiveOverlayRepository, 'listFor'>;
    overlays: ObjectiveOverlays;
    orphans: ObjectiveOrphanResolution;
    activity: ObjectiveActivity;
    detail: ObjectiveDetail;
    lookup: ObjectiveLookup;
    identity: Pick<Identity, 'session'>;
  }) {
    this.reader = props.reader;
    this.overlayRepository = props.overlayRepository;
    this.overlays = props.overlays;
    this.orphans = props.orphans;
    this.activity = props.activity;
    this.detail = props.detail;
    this.lookup = props.lookup;
    this.person = new SignedInPerson({ identity: props.identity });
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
        const userId = await this.signedIn(request);
        const [connections, overlays] = await Promise.all([
          this.reader.recordsFor({ connectedBy: userId }),
          this.overlayRepository.listFor({ userId }),
        ]);
        return ObjectivesAssembly.assemble({
          connections,
          overlays,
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
          userId: await this.signedIn(request),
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
          userId: await this.signedIn(request),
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
          userId: await this.signedIn(request),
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
          userId: await this.signedIn(request),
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
          userId: await this.signedIn(request),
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
          userId: await this.signedIn(request),
          nodeId: request.params.nodeId,
          resolution: request.body,
        }),
    );
  }

  private async signedIn(request: FastifyRequest): Promise<string> {
    const userId = await this.person.of(request);
    if (userId === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return userId;
  }
}
