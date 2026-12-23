import { z } from 'zod';

import type { AgentProfileBenchRepository } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import type { AgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type { AssignedAgentProfile } from '#src/agent-profiles/services/agent-profile-lookup/assigned-agent-profile.ts';

const repositoryAgentProfileLookupPropsSchema = z.object({
  profiles: z.custom<Pick<AgentProfileRepository, 'get'>>(),
  assignments: z.custom<Pick<AgentProfileBenchRepository, 'listFor'>>(),
});

/** What other parts of Dash may read about a person's agent: who it is and where it may run. */
export interface AgentProfileLookup {
  /** The owner's profile, archived or not, or `null` for one that is unknown or another person's. */
  forOwner(props: {
    ownerUserId: string;
    agentProfileId: string;
  }): Promise<AssignedAgentProfile | null>;
}

export class RepositoryAgentProfileLookup implements AgentProfileLookup {
  private readonly profiles: Pick<AgentProfileRepository, 'get'>;
  private readonly assignments: Pick<AgentProfileBenchRepository, 'listFor'>;

  constructor(props: z.input<typeof repositoryAgentProfileLookupPropsSchema>) {
    const parsed = repositoryAgentProfileLookupPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.assignments = parsed.assignments;
  }

  async forOwner(props: {
    ownerUserId: string;
    agentProfileId: string;
  }): Promise<AssignedAgentProfile | null> {
    const profile = await this.profiles.get({
      ownerUserId: props.ownerUserId,
      id: props.agentProfileId,
    });
    if (profile === null) {
      return null;
    }

    const assigned = await this.assignments.listFor({
      agentProfileIds: [profile.id],
    });
    return {
      id: profile.id,
      name: profile.name,
      archived: profile.archivedAt !== null,
      benches: (assigned.get(profile.id) ?? []).map(
        ({ benchId, isDefault }) => ({ benchId, isDefault }),
      ),
    };
  }
}
