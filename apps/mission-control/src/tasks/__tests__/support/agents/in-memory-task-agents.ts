import { randomUUID } from 'node:crypto';

import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { AssignedAgentProfile } from '#src/agent-profiles/services/agent-profile-lookup/assigned-agent-profile.ts';

/** Each person's agents, as the tasks module reads them. */
export class InMemoryTaskAgents implements AgentProfileLookup {
  private readonly stored = new Map<
    string,
    { ownerUserId: string; agent: AssignedAgentProfile }
  >();

  /** Gives the owner an agent assigned to `benchIds`, with `defaultBenchId` as its default, and answers its id. */
  add(props: {
    ownerUserId: string;
    name?: string;
    benchIds?: string[];
    defaultBenchId?: string;
    archived?: boolean;
  }): string {
    const id = randomUUID();
    this.stored.set(id, {
      ownerUserId: props.ownerUserId,
      agent: {
        id,
        name: props.name ?? 'Researcher',
        archived: props.archived ?? false,
        benches: (props.benchIds ?? []).map((benchId) => ({
          benchId,
          isDefault: benchId === props.defaultBenchId,
        })),
      },
    });
    return id;
  }

  archive(agentProfileId: string): void {
    const found = this.stored.get(agentProfileId);
    if (found !== undefined) {
      found.agent.archived = true;
    }
  }

  /** Replaces where the agent may run. */
  reassign(props: {
    agentProfileId: string;
    benchIds: string[];
    defaultBenchId?: string;
  }): void {
    const found = this.stored.get(props.agentProfileId);
    if (found !== undefined) {
      found.agent.benches = props.benchIds.map((benchId) => ({
        benchId,
        isDefault: benchId === props.defaultBenchId,
      }));
    }
  }

  async namesFor(props: {
    ownerUserId: string;
    agentProfileIds: readonly string[];
  }): Promise<ReadonlyMap<string, string>> {
    const found = await Promise.all(
      props.agentProfileIds.map((agentProfileId) =>
        this.forOwner({ ownerUserId: props.ownerUserId, agentProfileId }),
      ),
    );
    return new Map(
      found.flatMap((agent) =>
        agent === null ? [] : [[agent.id, agent.name] as const],
      ),
    );
  }

  async forOwner(props: {
    ownerUserId: string;
    agentProfileId: string;
  }): Promise<AssignedAgentProfile | null> {
    const found = this.stored.get(props.agentProfileId);
    return found?.ownerUserId === props.ownerUserId ? found.agent : null;
  }
}
