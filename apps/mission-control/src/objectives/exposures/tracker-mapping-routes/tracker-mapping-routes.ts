import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  trackerFieldBodySchema,
  trackerMappingParamsSchema,
  trackerMappingSchema,
  trackerMappingSummariesSchema,
  trackerPriorityParamsSchema,
  trackerPriorityValuesBodySchema,
  trackerStageBodySchema,
  trackerStageParamsSchema,
} from '#src/objectives/contracts/tracker-mappings/tracker-mapping-settings.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { TrackerMappedRowRepository } from '#src/objectives/repositories/tracker-mapped-rows/tracker-mapped-row-repository.ts';
import {
  DrizzleTrackerMappingChangeRepository,
  type TrackerMappingChangeRepository,
} from '#src/objectives/repositories/tracker-mapping-changes/tracker-mapping-change-repository.ts';
import type { TrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import {
  DrizzleTrackerScopeCatalog,
  type TrackerScopeCatalog,
} from '#src/objectives/repositories/tracker-scope-catalog/tracker-scope-catalog.ts';
import { LiveFieldMappingChangeAnnouncer } from '#src/objectives/services/field-mapping-change-announcer/field-mapping-change-announcer.ts';
import type { FieldMappingFields } from '#src/objectives/services/field-mapping-fields/field-mapping-fields.ts';
import type { MappingApplier } from '#src/objectives/services/tracker-mapping-applier/mapping-applier.ts';
import {
  StoredTrackerMappingDetails,
  type TrackerMappingDetails,
} from '#src/objectives/services/tracker-mapping-details/tracker-mapping-details.ts';
import { ConnectedTrackerMappingFieldOptions } from '#src/objectives/services/tracker-mapping-details/tracker-mapping-field-options.ts';
import {
  TrackedTrackerMappingSettings,
  type TrackerMappingSettings,
  type TrackerMappingTarget,
} from '#src/objectives/services/tracker-mapping-settings/tracker-mapping-settings.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

/** The transaction a mapping change runs in, and what connections cover of each scope. */
export interface TrackerMappingStores {
  changes: TrackerMappingChangeRepository;
  catalog: TrackerScopeCatalog;
}

const trackerMappingRoutesPropsSchema = z.object({
  details: z.custom<TrackerMappingDetails>(),
  settings: z.custom<TrackerMappingSettings>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * The stage, priority and due date mappings of the active workspace's GitHub organizations and
 * Jira spaces, which any of its members reads and changes. A mapping of another workspace
 * answers 404:
 * - `GET /objectives/mappings`: each mapping and how many seen values no stage row holds.
 * - `GET /objectives/mappings/:mappingId`: its rows, the values reads have met and the fields
 *   to choose from.
 * - `PUT /objectives/mappings/:mappingId/stages/:stage`: a stage row's values.
 * - `PUT /objectives/mappings/:mappingId/priority`: the priority field.
 * - `PUT /objectives/mappings/:mappingId/priority/:priority`: a P row's values.
 * - `PUT /objectives/mappings/:mappingId/due-date`: the due date field.
 *
 * Changes answer the mapping as it is afterwards.
 */
export class TrackerMappingRoutes {
  private readonly details: TrackerMappingDetails;
  private readonly settings: TrackerMappingSettings;
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof trackerMappingRoutesPropsSchema>) {
    const parsed = trackerMappingRoutesPropsSchema.parse(props);
    this.details = parsed.details;
    this.settings = parsed.settings;
    this.members = new SignedInMember(parsed);
  }

  register(app: ZodFastifyInstance): void {
    this.registerReads(app);
    this.registerStages(app);
    this.registerFields(app);
  }

  private registerReads(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/mappings',
      { schema: { response: { 200: trackerMappingSummariesSchema } } },
      async (request) => ({
        mappings: await this.details.list(await this.member(request)),
      }),
    );

    app.get(
      '/objectives/mappings/:mappingId',
      {
        schema: {
          params: trackerMappingParamsSchema,
          response: { 200: trackerMappingSchema },
        },
      },
      async (request) =>
        this.details.read({
          ...(await this.member(request)),
          mappingId: request.params.mappingId,
        }),
    );
  }

  private registerStages(app: ZodFastifyInstance): void {
    app.put(
      '/objectives/mappings/:mappingId/stages/:stage',
      {
        config: RouteWrites.browser(),
        schema: {
          params: trackerStageParamsSchema,
          body: trackerStageBodySchema,
          response: { 200: trackerMappingSchema },
        },
      },
      async (request) =>
        this.changed(request, async (member) =>
          this.settings.setStage({
            ...request.body,
            ...TrackerMappingRoutes.target(member, request.params),
            stage: request.params.stage,
          }),
        ),
    );

    app.put(
      '/objectives/mappings/:mappingId/priority/:priority',
      {
        config: RouteWrites.browser(),
        schema: {
          params: trackerPriorityParamsSchema,
          body: trackerPriorityValuesBodySchema,
          response: { 200: trackerMappingSchema },
        },
      },
      async (request) =>
        this.changed(request, async (member) =>
          this.settings.setPriority({
            ...TrackerMappingRoutes.target(member, request.params),
            priority: request.params.priority,
            values: request.body.values,
          }),
        ),
    );
  }

  private registerFields(app: ZodFastifyInstance): void {
    const options = {
      config: RouteWrites.browser(),
      schema: {
        params: trackerMappingParamsSchema,
        body: trackerFieldBodySchema,
        response: { 200: trackerMappingSchema },
      },
    };

    app.put(
      '/objectives/mappings/:mappingId/priority',
      options,
      async (request) =>
        this.changed(request, async (member) =>
          this.settings.setPriorityField({
            ...TrackerMappingRoutes.target(member, request.params),
            field: request.body.field,
          }),
        ),
    );

    app.put(
      '/objectives/mappings/:mappingId/due-date',
      options,
      async (request) =>
        this.changed(request, async (member) =>
          this.settings.setDueDateField({
            ...TrackerMappingRoutes.target(member, request.params),
            field: request.body.field,
          }),
        ),
    );
  }

  /** Makes a signed-in member's change and answers the mapping as it is afterwards. */
  private async changed(
    request: FastifyRequest<{ Params: unknown }>,
    change: (member: ActiveMember) => Promise<void>,
  ) {
    const member = await this.member(request);
    await change(member);
    return this.details.read({
      ...member,
      ...trackerMappingParamsSchema.parse(request.params),
    });
  }

  private async member(request: FastifyRequest): Promise<ActiveMember> {
    const member = await this.members.inActiveWorkspace(request);
    if (member === null) {
      throw new ObjectivesSignInRequiredError();
    }
    return member;
  }

  /** What the routes keep in `database` beside the mappings themselves. */
  static storedIn(props: { database: Database }): TrackerMappingStores {
    return {
      changes: new DrizzleTrackerMappingChangeRepository(props),
      catalog: new DrizzleTrackerScopeCatalog(props),
    };
  }

  /** The routes over the stored mappings, telling open browsers when one changes. */
  static on(props: {
    trackerMappings: TrackerMappingRepository;
    mappingStores: TrackerMappingStores;
    mappedRows: TrackerMappedRowRepository;
    applier: Pick<MappingApplier, 'restage'>;
    fieldMapping: FieldMappingFields;
    liveEvents: LiveEvents;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }): TrackerMappingRoutes {
    return new TrackerMappingRoutes({
      details: new StoredTrackerMappingDetails({
        mappings: props.trackerMappings,
        catalog: props.mappingStores.catalog,
        fieldOptions: new ConnectedTrackerMappingFieldOptions({
          fields: props.fieldMapping,
        }),
      }),
      settings: new TrackedTrackerMappingSettings({
        mappings: props.trackerMappings,
        changes: props.mappingStores.changes,
        rows: props.mappedRows,
        applier: props.applier,
        announcer: new LiveFieldMappingChangeAnnouncer({
          liveEvents: props.liveEvents,
        }),
      }),
      identity: props.identity,
      workspaces: props.workspaces,
    });
  }

  private static target(
    member: ActiveMember,
    params: { mappingId: string },
  ): TrackerMappingTarget {
    return { workspaceId: member.workspaceId, mappingId: params.mappingId };
  }
}
