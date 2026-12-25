import { z } from 'zod';

import { AgentProfilesSignInRequiredError } from '#src/agent-profiles/errors.ts';
import { agentProfileBenchAssignmentSchema } from '#src/agent-profiles/contracts/agent-profile-benches.ts';
import {
  agentProfileParamsSchema,
  agentProfileViewSchema,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import { AgentProfileViews } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-views.ts';
import type { OwnedAgentProfiles } from '#src/agent-profiles/services/owned-agent-profiles/owned-agent-profiles.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const agentProfileBenchRoutesPropsSchema = z.object({
  profiles: z.custom<Pick<OwnedAgentProfiles, 'assignBenches'>>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** Assign the benches one of the signed-in person's agent profiles may run on, from those they paired in their active workspace. */
export class AgentProfileBenchRoutes {
  private readonly profiles: Pick<OwnedAgentProfiles, 'assignBenches'>;
  private readonly members: SignedInMember;

  constructor(props: z.input<typeof agentProfileBenchRoutesPropsSchema>) {
    const parsed = agentProfileBenchRoutesPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.members = new SignedInMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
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
      async (request) => {
        const member = await this.members.inActiveWorkspace(request);
        if (member === null) {
          throw new AgentProfilesSignInRequiredError();
        }
        return AgentProfileViews.of(
          await this.profiles.assignBenches({
            ownerUserId: member.userId,
            workspaceId: member.workspaceId,
            id: request.params.id,
            assignment: request.body,
          }),
        );
      },
    );
  }
}
