import { z } from 'zod';

import { agentProfileBenchAssignmentSchema } from '#src/agent-profiles/contracts/agent-profile-benches.ts';
import {
  agentProfileParamsSchema,
  agentProfileViewSchema,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import { AgentProfileMember } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-member.ts';
import { AgentProfileViews } from '#src/agent-profiles/exposures/agent-profile-routes/agent-profile-views.ts';
import type { WorkspaceAgentProfiles } from '#src/agent-profiles/services/workspace-agent-profiles/workspace-agent-profiles.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const agentProfileBenchRoutesPropsSchema = z.object({
  profiles: z.custom<Pick<WorkspaceAgentProfiles, 'assignBenches'>>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** Assign the benches one of the active workspace's agent profiles may run on, from the workspace's benches. */
export class AgentProfileBenchRoutes {
  private readonly profiles: Pick<WorkspaceAgentProfiles, 'assignBenches'>;
  private readonly members: AgentProfileMember;

  constructor(props: z.input<typeof agentProfileBenchRoutesPropsSchema>) {
    const parsed = agentProfileBenchRoutesPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.members = new AgentProfileMember({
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
        const { workspaceId } = await this.members.of(request);
        return AgentProfileViews.of(
          await this.profiles.assignBenches({
            workspaceId,
            id: request.params.id,
            assignment: request.body,
          }),
        );
      },
    );
  }
}
