import { z } from 'zod';

import type { AgentProfileBenchRepository } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import type { AgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type { AssignedAgentProfile } from '#src/agent-profiles/services/agent-profile-lookup/assigned-agent-profile.ts';

const repositoryAgentProfileLookupPropsSchema = z.object({
  profiles: z.custom<Pick<AgentProfileRepository, 'get' | 'listNames'>>(),
  assignments: z.custom<Pick<AgentProfileBenchRepository, 'listFor'>>(),
});

/** What other parts of Dash may read about a workspace's agent: who it is and where it may run. */
export interface AgentProfileLookup {
  /** The workspace's profile, archived or not, or `null` for one that is unknown or another workspace's. */
  forWorkspace(props: {
    workspaceId: string;
    agentProfileId: string;
  }): Promise<AssignedAgentProfile | null>;
  /** The names, by id, of those of `agentProfileIds` that are the workspace's, archived profiles included. Unknown ids and other workspaces' have no entry. */
  namesFor(props: {
    workspaceId: string;
    agentProfileIds: readonly string[];
  }): Promise<ReadonlyMap<string, string>>;
}

export class RepositoryAgentProfileLookup implements AgentProfileLookup {
  private readonly profiles: Pick<AgentProfileRepository, 'get' | 'listNames'>;
  private readonly assignments: Pick<AgentProfileBenchRepository, 'listFor'>;

  constructor(props: z.input<typeof repositoryAgentProfileLookupPropsSchema>) {
    const parsed = repositoryAgentProfileLookupPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.assignments = parsed.assignments;
  }

  async forWorkspace(props: {
    workspaceId: string;
    agentProfileId: string;
  }): Promise<AssignedAgentProfile | null> {
    const profile = await this.profiles.get({
      workspaceId: props.workspaceId,
      id: props.agentProfileId,
    });
    if (profile === null) {
      return null;
    }

    const assigned = await this.assignments.listFor({
      workspaceId: props.workspaceId,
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

  async namesFor(props: {
    workspaceId: string;
    agentProfileIds: readonly string[];
  }): Promise<ReadonlyMap<string, string>> {
    if (props.agentProfileIds.length === 0) {
      return new Map();
    }
    const named = await this.profiles.listNames({
      workspaceId: props.workspaceId,
      ids: props.agentProfileIds,
    });
    return new Map(named.map(({ id, name }) => [id, name]));
  }
}
