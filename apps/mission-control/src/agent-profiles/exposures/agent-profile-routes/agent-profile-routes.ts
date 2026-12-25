import { z } from 'zod';

import {
  agentProfileChangesSchema,
  agentProfileListQuerySchema,
  agentProfileListSchema,
  agentProfileParamsSchema,
  agentProfileViewSchema,
  newAgentProfileSchema,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import { AgentProfileMember } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-member.ts';
import { AgentProfileViews } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-views.ts';
import type { WorkspaceAgentProfiles } from '#src/agent-profiles/services/workspace-agent-profiles/workspace-agent-profiles.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const agentProfilesPath = '/api/agent-profiles';

const agentProfileRoutesPropsSchema = z.object({
  profiles: z.custom<WorkspaceAgentProfiles>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** List, read, create, edit, archive and unarchive the active workspace's agent profiles. */
export class AgentProfileRoutes {
  private readonly profiles: WorkspaceAgentProfiles;
  private readonly members: AgentProfileMember;

  constructor(props: z.input<typeof agentProfileRoutesPropsSchema>) {
    const parsed = agentProfileRoutesPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.members = new AgentProfileMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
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
        const { workspaceId } = await this.members.of(request);
        const profiles = await this.profiles.list({
          workspaceId,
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
        const { userId, workspaceId } = await this.members.of(request);
        const created = await this.profiles.create({
          workspaceId,
          ownerUserId: userId,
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
      async (request) => {
        const { workspaceId } = await this.members.of(request);
        return AgentProfileViews.of(
          await this.profiles.get({ workspaceId, id: request.params.id }),
        );
      },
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
      async (request) => {
        const { workspaceId } = await this.members.of(request);
        return AgentProfileViews.of(
          await this.profiles.update({
            workspaceId,
            id: request.params.id,
            changes: request.body,
          }),
        );
      },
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
      async (request) => {
        const { workspaceId } = await this.members.of(request);
        return AgentProfileViews.of(
          await this.profiles.setArchived({
            workspaceId,
            id: request.params.id,
            archived: props.archived,
          }),
        );
      },
    );
  }
}
