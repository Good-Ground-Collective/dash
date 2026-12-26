import { z } from 'zod';

import { agentProfileParamsSchema } from '#src/agent-profiles/contracts/agent-profiles.ts';
import { agentTokenLoansSchema } from '#src/agent-profiles/contracts/agent-token-loans.ts';
import { AgentProfileMember } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-member.ts';
import type { AgentTokenLoans } from '#src/agent-profiles/services/agent-token-loans/agent-token-loans.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const agentTokenLoanRoutesPropsSchema = z.object({
  loans: z.custom<AgentTokenLoans>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** Lend the signed-in person's Claude tokens to an agent of their active workspace. */
export class AgentTokenLoanRoutes {
  private readonly loans: AgentTokenLoans;
  private readonly members: AgentProfileMember;

  constructor(props: z.input<typeof agentTokenLoanRoutesPropsSchema>) {
    const parsed = agentTokenLoanRoutesPropsSchema.parse(props);
    this.loans = parsed.loans;
    this.members = new AgentProfileMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
  }

  register(app: ZodFastifyInstance): void {
    app.put(
      '/api/agent-profiles/:id/claude-tokens',
      {
        config: RouteWrites.browser(),
        schema: {
          params: agentProfileParamsSchema,
          body: agentTokenLoansSchema,
          response: { 200: agentTokenLoansSchema },
        },
      },
      async (request) => {
        const { userId, workspaceId } = await this.members.of(request);
        await this.loans.replace({
          workspaceId,
          lenderUserId: userId,
          agentProfileId: request.params.id,
          loans: request.body.tokens,
        });
        return request.body;
      },
    );
  }
}
