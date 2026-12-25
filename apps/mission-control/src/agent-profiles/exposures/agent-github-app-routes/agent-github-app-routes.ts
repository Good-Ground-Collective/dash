import { z } from 'zod';

import {
  agentGithubAppConnectionSchema,
  githubAppRejectedResponseSchema,
} from '#src/agent-profiles/contracts/agent-github-app.ts';
import {
  agentProfileParamsSchema,
  agentProfileViewSchema,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import { GithubAppRejectedError } from '#src/agent-profiles/errors.ts';
import { AgentProfileMember } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-member.ts';
import { AgentProfileViews } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-views.ts';
import type { WorkspaceAgentProfiles } from '#src/agent-profiles/services/workspace-agent-profiles/workspace-agent-profiles.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { ActiveMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const githubAppPath = '/api/agent-profiles/:id/github-app';

const agentGithubAppRoutesPropsSchema = z.object({
  profiles:
    z.custom<
      Pick<WorkspaceAgentProfiles, 'connectGithubApp' | 'disconnectGithubApp'>
    >(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  authorization: z.custom<Pick<WorkspaceAuthorization, 'require'>>(),
});

/** Connect, replace and disconnect the GitHub App of one of the active workspace's agent profiles, which needs `connections:manage` there. The request body holds a private key, so it is never logged or answered back. */
export class AgentGithubAppRoutes {
  private readonly profiles: Pick<
    WorkspaceAgentProfiles,
    'connectGithubApp' | 'disconnectGithubApp'
  >;
  private readonly members: AgentProfileMember;
  private readonly authorization: Pick<WorkspaceAuthorization, 'require'>;

  constructor(props: z.input<typeof agentGithubAppRoutesPropsSchema>) {
    const parsed = agentGithubAppRoutesPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.members = new AgentProfileMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
    this.authorization = parsed.authorization;
  }

  register(app: ZodFastifyInstance): void {
    this.registerConnecting(app);
    this.registerDisconnecting(app);
  }

  private registerConnecting(app: ZodFastifyInstance): void {
    app.put(
      githubAppPath,
      {
        config: RouteWrites.browser(),
        errorHandler: (error, _request, reply) => {
          if (error instanceof GithubAppRejectedError) {
            return reply.code(422).send({
              statusCode: error.statusCode,
              code: error.code,
              error: 'Unprocessable Entity',
              message: error.message,
              reason: error.reason,
              missing: [...error.missing],
            });
          }
          throw error;
        },
        schema: {
          params: agentProfileParamsSchema,
          body: agentGithubAppConnectionSchema,
          response: {
            200: agentProfileViewSchema,
            422: githubAppRejectedResponseSchema,
          },
        },
      },
      async (request) => {
        const { workspaceId } = await this.manager(request);
        return AgentProfileViews.of(
          await this.profiles.connectGithubApp({
            workspaceId,
            id: request.params.id,
            app: request.body,
          }),
        );
      },
    );
  }

  private registerDisconnecting(app: ZodFastifyInstance): void {
    app.delete(
      githubAppPath,
      {
        config: RouteWrites.browser(),
        schema: {
          params: agentProfileParamsSchema,
          response: { 200: agentProfileViewSchema },
        },
      },
      async (request) => {
        const { workspaceId } = await this.manager(request);
        return AgentProfileViews.of(
          await this.profiles.disconnectGithubApp({
            workspaceId,
            id: request.params.id,
          }),
        );
      },
    );
  }

  /** The member of the request, once their role holds `connections:manage`. Asking for the member first keeps 409 apart from 401 for a person with no active workspace. */
  private async manager(
    request: Parameters<AgentProfileMember['of']>[0],
  ): Promise<Pick<ActiveMember, 'workspaceId'>> {
    await this.members.of(request);
    return this.authorization.require({
      request,
      permission: 'connections:manage',
    });
  }
}
