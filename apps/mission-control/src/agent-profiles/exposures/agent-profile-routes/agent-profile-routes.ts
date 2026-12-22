import { z } from 'zod';

import {
  agentProfileChangesSchema,
  agentProfileListQuerySchema,
  agentProfileListSchema,
  agentProfileParamsSchema,
  agentProfileViewSchema,
  newAgentProfileSchema,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import { AgentProfileOwner } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-owner.ts';
import { AgentProfileViews } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-views.ts';
import type { OwnedAgentProfiles } from '#src/agent-profiles/services/owned-agent-profiles/owned-agent-profiles.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const agentProfilesPath = '/api/agent-profiles';

const agentProfileRoutesPropsSchema = z.object({
  profiles: z.custom<OwnedAgentProfiles>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/** List, read, create, edit, archive and unarchive the signed-in person's agent profiles. */
export class AgentProfileRoutes {
  private readonly profiles: OwnedAgentProfiles;
  private readonly owner: AgentProfileOwner;

  constructor(props: z.input<typeof agentProfileRoutesPropsSchema>) {
    const parsed = agentProfileRoutesPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.owner = new AgentProfileOwner({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    this.registerCollection(app);
    this.registerProfile(app);
    this.registerArchiving(app, { action: 'archive', archived: true });
    this.registerArchiving(app, { action: 'unarchive', archived: false });
  }

  private registerCollection(app: ZodFastifyInstance): void {
    app.get(
      agentProfilesPath,
      {
        schema: {
          querystring: agentProfileListQuerySchema,
          response: { 200: agentProfileListSchema },
        },
      },
      async (request) => {
        const profiles = await this.profiles.list({
          ownerUserId: await this.owner.of(request),
          includeArchived: request.query.archived,
        });
        return {
          profiles: profiles.map((profile) => AgentProfileViews.of(profile)),
        };
      },
    );

    app.post(
      agentProfilesPath,
      {
        config: RouteWrites.browser(),
        schema: {
          body: newAgentProfileSchema,
          response: { 201: agentProfileViewSchema },
        },
      },
      async (request, reply) => {
        const created = await this.profiles.create({
          ownerUserId: await this.owner.of(request),
          ...request.body,
        });
        return reply.code(201).send(AgentProfileViews.of(created));
      },
    );
  }

  private registerProfile(app: ZodFastifyInstance): void {
    app.get(
      `${agentProfilesPath}/:id`,
      {
        schema: {
          params: agentProfileParamsSchema,
          response: { 200: agentProfileViewSchema },
        },
      },
      async (request) =>
        AgentProfileViews.of(
          await this.profiles.get({
            ownerUserId: await this.owner.of(request),
            id: request.params.id,
          }),
        ),
    );

    app.patch(
      `${agentProfilesPath}/:id`,
      {
        config: RouteWrites.browser(),
        schema: {
          params: agentProfileParamsSchema,
          body: agentProfileChangesSchema,
          response: { 200: agentProfileViewSchema },
        },
      },
      async (request) =>
        AgentProfileViews.of(
          await this.profiles.update({
            ownerUserId: await this.owner.of(request),
            id: request.params.id,
            changes: request.body,
          }),
        ),
    );
  }

  private registerArchiving(
    app: ZodFastifyInstance,
    props: { action: 'archive' | 'unarchive'; archived: boolean },
  ): void {
    app.post(
      `${agentProfilesPath}/:id/${props.action}`,
      {
        config: RouteWrites.browser(),
        schema: {
          params: agentProfileParamsSchema,
          response: { 200: agentProfileViewSchema },
        },
      },
      async (request) =>
        AgentProfileViews.of(
          await this.profiles.setArchived({
            ownerUserId: await this.owner.of(request),
            id: request.params.id,
            archived: props.archived,
          }),
        ),
    );
  }
}
