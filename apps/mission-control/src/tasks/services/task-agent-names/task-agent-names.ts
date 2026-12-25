import { z } from 'zod';

import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { Task } from '#src/tasks/contracts/task.ts';

const lookedUpTaskAgentNamesPropsSchema = z.object({
  agents: z.custom<AgentProfileLookup>(),
});

export interface TaskAgentNames {
  /** The names of the workspace's agents that the tasks run as, by agent id, archived agents included. */
  of(props: {
    workspaceId: string;
    tasks: readonly (Task | null)[];
  }): Promise<ReadonlyMap<string, string>>;
}

export class LookedUpTaskAgentNames implements TaskAgentNames {
  private readonly agents: AgentProfileLookup;

  constructor(props: z.input<typeof lookedUpTaskAgentNamesPropsSchema>) {
    this.agents = lookedUpTaskAgentNamesPropsSchema.parse(props).agents;
  }

  async of(props: {
    workspaceId: string;
    tasks: readonly (Task | null)[];
  }): Promise<ReadonlyMap<string, string>> {
    const agentIds = new Set(
      props.tasks.flatMap((task) => task?.agentId ?? []),
    );
    return this.agents.namesFor({
      workspaceId: props.workspaceId,
      agentProfileIds: [...agentIds],
    });
  }
}
