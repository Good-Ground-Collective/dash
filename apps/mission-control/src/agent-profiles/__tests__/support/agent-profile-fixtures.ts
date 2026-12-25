import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  type NewAgentProfile,
  newAgentProfileSchema,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import type { ServicePrincipalRecord } from '#src/auth/repositories/service-principals/service-principal-repository.ts';

export const agentProfilePeople = {
  ada: '00000000-0000-4000-8000-0000000000a1',
  grace: '00000000-0000-4000-8000-0000000000a2',
} as const;

/** A workspace beside the founding one, where the agent tests keep what must stay out of reach. */
export const otherAgentWorkspaceId = '00000000-0000-4000-8000-00000000000c';

export class AgentProfileFixtures {
  /** A new profile called `name` that Ada created in the founding workspace, with everything else left to its default. */
  static adas(
    name: string,
  ): NewAgentProfile & { workspaceId: string; ownerUserId: string } {
    return {
      workspaceId: foundingWorkspaceId,
      ownerUserId: agentProfilePeople.ada,
      ...newAgentProfileSchema.parse({ name }),
    };
  }

  /** A bench account called `name`, on a machine of its own, in the founding workspace unless `workspaceId` says otherwise. */
  static bench(props: {
    ownerUserId: string;
    name: string;
    workspaceId?: string;
  }): ServicePrincipalRecord {
    const id = crypto.randomUUID();
    return {
      id,
      workspaceId: foundingWorkspaceId,
      ...props,
      email: `svc-${id}@service.invalid`,
      benchId: `bench-${id}`,
      agentName: null,
      description: 'A test bench',
      hue: 'neutral',
      scopes: [],
    };
  }
}
