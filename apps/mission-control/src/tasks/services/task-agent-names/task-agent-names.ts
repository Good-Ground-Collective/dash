import { z } from 'zod';

import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { Task } from '#src/tasks/contracts/task.ts';

const lookedUpTaskAgentNamesPropsSchema = z.object({
  agents: z.custom<AgentProfileLookup>(),
});

export interface TaskAgentNames {
  /** The names of the agents that the tasks run as, each from its task's workspace, by agent id, archived agents included. */
  of(props: {
    tasks: readonly (Task | null)[];
  }): Promise<ReadonlyMap<string, string>>;
}

export class LookedUpTaskAgentNames implements TaskAgentNames {
  private readonly agents: AgentProfileLookup;

  constructor(props: z.input<typeof lookedUpTaskAgentNamesPropsSchema>) {
    this.agents = lookedUpTaskAgentNamesPropsSchema.parse(props).agents;
  }

  async of(props: {
    tasks: readonly (Task | null)[];
  }): Promise<ReadonlyMap<string, string>> {
    const byWorkspace = Map.groupBy(
      props.tasks.filter((task) => task !== null),
      (task) => task.workspaceId,
    );
    const names = await Promise.all(
      [...byWorkspace].map(([workspaceId, tasks]) =>
        this.namesIn(workspaceId, tasks),
      ),
    );
    return new Map(names.flatMap((named) => [...named]));
  }

  private namesIn(
    workspaceId: string,
    tasks: readonly Task[],
  ): Promise<ReadonlyMap<string, string>> {
    const agentIds = new Set(tasks.flatMap((task) => task.agentId ?? []));
    return this.agents.namesFor({
      workspaceId,
      agentProfileIds: [...agentIds],
    });
  }
}
