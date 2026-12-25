import { randomUUID } from 'node:crypto';

import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { AssignedAgentProfile } from '#src/agent-profiles/services/agent-profile-lookup/assigned-agent-profile.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Each workspace's agents, as the tasks module reads them. */
export class InMemoryTaskAgents implements AgentProfileLookup {
  private readonly stored = new Map<
    string,
    { workspaceId: string; agent: AssignedAgentProfile }
  >();

  /** Gives the founding workspace, or `workspaceId`, an agent assigned to `benchIds`, with `defaultBenchId` as its default, and answers its id. */
  add(props: {
    workspaceId?: string;
    name?: string;
    benchIds?: string[];
    defaultBenchId?: string;
    archived?: boolean;
  }): string {
    const id = randomUUID();
    this.stored.set(id, {
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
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
    workspaceId: string;
    agentProfileIds: readonly string[];
  }): Promise<ReadonlyMap<string, string>> {
    const found = await Promise.all(
      props.agentProfileIds.map((agentProfileId) =>
        this.forWorkspace({
          workspaceId: props.workspaceId,
          agentProfileId,
        }),
      ),
    );
    return new Map(
      found.flatMap((agent) =>
        agent === null ? [] : [[agent.id, agent.name] as const],
      ),
    );
  }

  async forWorkspace(props: {
    workspaceId: string;
    agentProfileId: string;
  }): Promise<AssignedAgentProfile | null> {
    const found = this.stored.get(props.agentProfileId);
    return found?.workspaceId === props.workspaceId ? found.agent : null;
  }
}
