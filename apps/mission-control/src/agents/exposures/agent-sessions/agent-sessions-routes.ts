import { z } from 'zod';

import { agentSessionsSchema } from '#src/agents/contracts/agent-session.ts';
import { currentSessionWindowMilliseconds } from '#src/agents/definitions/session-window/session-window.ts';
import { AgentSessionsSignInRequiredError } from '#src/agents/errors.ts';
import type { AgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import type { AgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import { AgentSessionRollup } from '#src/agents/services/agent-session-rollup/agent-session-rollup.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import { SignedInPerson } from '#src/auth/services/signed-in-person/signed-in-person.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const agentSessionsRoutesPropsSchema = z.object({
  sessions: z.custom<AgentSessionRepository>(),
  usage: z.custom<AgentSessionUsageRepository>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/** `GET /api/agents/sessions`, for a signed-in person: sessions where anything reported in the last 24 hours, with their subagents rolled up under them and the usage OTLP reported for each. */
export class AgentSessionsRoutes {
  private readonly sessions: AgentSessionRepository;
  private readonly usage: AgentSessionUsageRepository;
  private readonly person: SignedInPerson;

  constructor(props: z.input<typeof agentSessionsRoutesPropsSchema>) {
    const parsed = agentSessionsRoutesPropsSchema.parse(props);
    this.sessions = parsed.sessions;
    this.usage = parsed.usage;
    this.person = new SignedInPerson({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/agents/sessions',
      { schema: { response: { 200: agentSessionsSchema } } },
      async (request) => {
        if ((await this.person.of(request)) === null) {
          throw new AgentSessionsSignInRequiredError();
        }

        const states = await this.sessions.listUpdatedSince({
          since: new Date(Date.now() - currentSessionWindowMilliseconds),
        });
        const sessions = AgentSessionRollup.sessions(states);
        const totals = await this.usage.totalsFor({ sessions });
        return { sessions: AgentSessionRollup.withUsage({ sessions, totals }) };
      },
    );
  }
}
