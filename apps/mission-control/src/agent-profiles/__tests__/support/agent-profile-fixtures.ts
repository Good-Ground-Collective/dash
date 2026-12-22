import {
  type NewAgentProfile,
  newAgentProfileSchema,
} from '#src/agent-profiles/contracts/agent-profiles.ts';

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
}
