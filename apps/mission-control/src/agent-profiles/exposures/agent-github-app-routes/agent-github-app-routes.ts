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
import { AgentProfileOwner } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-owner.ts';
import { AgentProfileViews } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-views.ts';
import type { OwnedAgentProfiles } from '#src/agent-profiles/services/owned-agent-profiles/owned-agent-profiles.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const githubAppPath = '/api/agent-profiles/:id/github-app';

const agentGithubAppRoutesPropsSchema = z.object({
  profiles:
    z.custom<
      Pick<OwnedAgentProfiles, 'connectGithubApp' | 'disconnectGithubApp'>
    >(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/** Connect, replace and disconnect the GitHub App of one of the signed-in person's agent profiles. The request body holds a private key, so it is never logged or answered back. */
export class AgentGithubAppRoutes {
  private readonly profiles: Pick<
    OwnedAgentProfiles,
    'connectGithubApp' | 'disconnectGithubApp'
  >;
  private readonly owner: AgentProfileOwner;

  constructor(props: z.input<typeof agentGithubAppRoutesPropsSchema>) {
    const parsed = agentGithubAppRoutesPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.owner = new AgentProfileOwner({ identity: parsed.identity });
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
      async (request) =>
        AgentProfileViews.of(
          await this.profiles.connectGithubApp({
            ownerUserId: await this.owner.of(request),
            id: request.params.id,
            app: request.body,
          }),
        ),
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
      async (request) =>
        AgentProfileViews.of(
          await this.profiles.disconnectGithubApp({
            ownerUserId: await this.owner.of(request),
            id: request.params.id,
          }),
        ),
    );
  }
}
