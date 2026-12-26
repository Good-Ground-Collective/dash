import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import {
  fieldMappingChangeBodySchema,
  fieldMappingFieldsQuerySchema,
  fieldMappingFieldsSchema,
  fieldMappingResetQuerySchema,
  fieldMappingsSchema,
} from '#src/objectives/contracts/field-mapping.ts';
import { ObjectivesSignInRequiredError } from '#src/objectives/errors.ts';
import type { FieldMappingRepository } from '#src/objectives/repositories/field-mappings/field-mapping-repository.ts';
import { LiveFieldMappingChangeAnnouncer } from '#src/objectives/services/field-mapping-change-announcer/field-mapping-change-announcer.ts';
import type { FieldMappingFields } from '#src/objectives/services/field-mapping-fields/field-mapping-fields.ts';
import {
  type FieldMappingSettings,
  StoredFieldMappingSettings,
} from '#src/objectives/services/field-mapping-settings/field-mapping-settings.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const fieldMappingRoutesPropsSchema = z.object({
  fields: z.custom<FieldMappingFields>(),
  settings: z.custom<FieldMappingSettings>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * The priority and due date mapping settings. The fields offered are those of the active workspace’s
 * GitHub connections and of the Jira sites the person added there, and the mappings those of the
 * person’s own connections; any other connection answers 404:
 * - `GET /objectives/field-mapping/fields?connectionId&scopeNodeId`: the mappable fields of one
 *   GitHub organization or Jira space, listed by the tracker as it is asked.
 * - `GET /objectives/field-mapping`: the mapping of every organization and space.
 * - `PUT /objectives/field-mapping`: chooses a field, or the priority a value stands for.
 * - `DELETE /objectives/field-mapping?…`: clears one of those choices.
 *
 * Changes answer the mappings as they are afterwards.
 */
export class FieldMappingRoutes {
  private readonly fields: FieldMappingFields;
  private readonly settings: FieldMappingSettings;
  private readonly members: SignedInMember;
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof fieldMappingRoutesPropsSchema>) {
    const parsed = fieldMappingRoutesPropsSchema.parse(props);
    this.fields = parsed.fields;
    this.settings = parsed.settings;
    this.members = new SignedInMember(parsed);
    this.person = new SignedInPerson({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    this.registerFields(app);
    this.registerMappings(app);
  }

  private registerFields(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/field-mapping/fields',
      {
        schema: {
          querystring: fieldMappingFieldsQuerySchema,
          response: { 200: fieldMappingFieldsSchema },
        },
      },
      async (request) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new ObjectivesSignInRequiredError();
        }
        const fields = await this.fields.list({
          ...request.query,
          userId: member.userId,
          workspaceId: member.workspaceId,
        });
        return { fields: [...fields] };
      },
    );
  }

  private registerMappings(app: ZodFastifyInstance): void {
    app.get(
      '/objectives/field-mapping',
      { schema: { response: { 200: fieldMappingsSchema } } },
      async (request) =>
        this.settings.list({ userId: await this.signedIn(request) }),
    );

    app.put(
      '/objectives/field-mapping',
      {
        config: RouteWrites.browser(),
        schema: {
          body: fieldMappingChangeBodySchema,
          response: { 200: fieldMappingsSchema },
        },
      },
      async (request) =>
        this.settings.change({
          ...request.body,
          userId: await this.signedIn(request),
        }),
    );

    app.delete(
      '/objectives/field-mapping',
      {
        config: RouteWrites.browser(),
        schema: {
          querystring: fieldMappingResetQuerySchema,
          response: { 200: fieldMappingsSchema },
        },
      },
      async (request) =>
        this.settings.reset({
          ...request.query,
          userId: await this.signedIn(request),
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

  /** The routes over the stored mappings, telling open browsers when one changes. */
  static on(props: {
    fieldMapping: FieldMappingFields;
    fieldMappingRepository: FieldMappingRepository;
    liveEvents: LiveEvents;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }): FieldMappingRoutes {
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
}
