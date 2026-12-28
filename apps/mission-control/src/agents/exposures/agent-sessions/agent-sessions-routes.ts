import { z } from 'zod';

import { agentSessionsSchema } from '#src/agents/contracts/agent-session.ts';
import { currentSessionWindowMilliseconds } from '#src/agents/definitions/session-window/session-window.ts';
import { AgentSessionsSignInRequiredError } from '#src/agents/errors.ts';
import type { AgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import type { AgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import { AgentSessionRollup } from '#src/agents/services/agent-session-rollup/agent-session-rollup.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const agentSessionsRoutesPropsSchema = z.object({
  sessions: z.custom<AgentSessionRepository>(),
  usage: z.custom<AgentSessionUsageRepository>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** `GET /api/agents/sessions`, for a signed-in person: their active workspace's sessions where anything reported in the last 24 hours, with their subagents rolled up under them and the usage OTLP reported for each. */
export class AgentSessionsRoutes {
  private readonly sessions: AgentSessionRepository;
  private readonly usage: AgentSessionUsageRepository;
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof agentSessionsRoutesPropsSchema>) {
    const parsed = agentSessionsRoutesPropsSchema.parse(props);
    this.sessions = parsed.sessions;
    this.usage = parsed.usage;
    this.members = new SignedInMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/agents/sessions',
      { schema: { response: { 200: agentSessionsSchema } } },
      async (request) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new AgentSessionsSignInRequiredError();
        }

        const states = await this.sessions.listUpdatedSince({
          since: new Date(Date.now() - currentSessionWindowMilliseconds),
          workspaceId: member.workspaceId,
        });
        const sessions = AgentSessionRollup.sessions(states);
        const totals = await this.usage.totalsFor({
          workspaceId: member.workspaceId,
          sessions,
        });
        return { sessions: AgentSessionRollup.withUsage({ sessions, totals }) };
      },
    );
  }
}
