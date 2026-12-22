import { z } from 'zod';

import { agentProfileBenchAssignmentSchema } from '#src/agent-profiles/contracts/agent-profile-benches.ts';
import {
  agentProfileParamsSchema,
  agentProfileViewSchema,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import { AgentProfileOwner } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-owner.ts';
import { AgentProfileViews } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-views.ts';
import type { OwnedAgentProfiles } from '#src/agent-profiles/services/owned-agent-profiles/owned-agent-profiles.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const agentProfileBenchRoutesPropsSchema = z.object({
  profiles: z.custom<Pick<OwnedAgentProfiles, 'assignBenches'>>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/** Assign the benches one of the signed-in person's agent profiles may run on. */
export class AgentProfileBenchRoutes {
  private readonly profiles: Pick<OwnedAgentProfiles, 'assignBenches'>;
  private readonly owner: AgentProfileOwner;

  constructor(props: z.input<typeof agentProfileBenchRoutesPropsSchema>) {
    const parsed = agentProfileBenchRoutesPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.owner = new AgentProfileOwner({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    app.put(
      '/api/agent-profiles/:id/benches',
      {
        config: RouteWrites.browser(),
        schema: {
          params: agentProfileParamsSchema,
          body: agentProfileBenchAssignmentSchema,
          response: { 200: agentProfileViewSchema },
        },
      },
      async (request) =>
        AgentProfileViews.of(
          await this.profiles.assignBenches({
            ownerUserId: await this.owner.of(request),
            id: request.params.id,
            assignment: request.body,
          }),
        ),
    );
  }
}
