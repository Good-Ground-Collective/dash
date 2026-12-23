import { z } from 'zod';

import { agentProfileParamsSchema } from '#src/agent-profiles/contracts/agent-profiles.ts';
import { agentTokenLoansSchema } from '#src/agent-profiles/contracts/agent-token-loans.ts';
import { AgentProfileOwner } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-owner.ts';
import type { AgentTokenLoans } from '#src/agent-profiles/services/agent-token-loans/agent-token-loans.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const agentTokenLoanRoutesPropsSchema = z.object({
  loans: z.custom<AgentTokenLoans>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/** Lend the signed-in person's Claude tokens to one of their agent profiles. */
export class AgentTokenLoanRoutes {
  private readonly loans: AgentTokenLoans;
  private readonly owner: AgentProfileOwner;

  constructor(props: z.input<typeof agentTokenLoanRoutesPropsSchema>) {
    const parsed = agentTokenLoanRoutesPropsSchema.parse(props);
    this.loans = parsed.loans;
    this.owner = new AgentProfileOwner({ identity: parsed.identity });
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
        await this.loans.replace({
          ownerUserId: await this.owner.of(request),
          agentProfileId: request.params.id,
          loans: request.body.tokens,
        });
        return request.body;
      },
    );
  }
}
