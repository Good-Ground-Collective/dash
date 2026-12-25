import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  type NewAgentProfile,
  newAgentProfileSchema,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import type { ServicePrincipalRecord } from '#src/auth/repositories/service-principals/service-principal-repository.ts';

export const agentProfileOwners = {
  ada: '00000000-0000-4000-8000-0000000000a1',
  grace: '00000000-0000-4000-8000-0000000000a2',
} as const;

export class AgentProfileFixtures {
  /** A new profile of Ada's called `name`, with everything else left to its default. */
  static adas(name: string): NewAgentProfile & { ownerUserId: string } {
    return {
      ownerUserId: agentProfileOwners.ada,
      ...newAgentProfileSchema.parse({ name }),
    };
  }

  /** A bench account called `name`, on a machine of its own. */
  static bench(props: {
    ownerUserId: string;
    name: string;
  }): ServicePrincipalRecord {
    const id = crypto.randomUUID();
    return {
      ...props,
      id,
      workspaceId: foundingWorkspaceId,
      email: `svc-${id}@service.invalid`,
      benchId: `bench-${id}`,
      agentName: null,
      description: 'A test bench',
      hue: 'neutral',
      scopes: [],
    };
  }
}
