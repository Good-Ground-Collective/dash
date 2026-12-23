import { z } from 'zod';

import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { Task } from '#src/tasks/contracts/task.ts';

const lookedUpTaskAgentNamesPropsSchema = z.object({
  agents: z.custom<AgentProfileLookup>(),
});

export interface TaskAgentNames {
  /** The names of the agents the owner's tasks run as, by agent id, archived agents included. */
  of(props: {
    ownerUserId: string;
    tasks: readonly (Task | null)[];
  }): Promise<ReadonlyMap<string, string>>;
}

export class LookedUpTaskAgentNames implements TaskAgentNames {
  private readonly agents: AgentProfileLookup;

  constructor(props: z.input<typeof lookedUpTaskAgentNamesPropsSchema>) {
    this.agents = lookedUpTaskAgentNamesPropsSchema.parse(props).agents;
  }

  async of(props: {
    ownerUserId: string;
    tasks: readonly (Task | null)[];
  }): Promise<ReadonlyMap<string, string>> {
    const agentIds = new Set(
      props.tasks.flatMap((task) => task?.agentId ?? []),
    );
    const found = await Promise.all(
      [...agentIds].map((agentProfileId) =>
        this.agents.forOwner({
          ownerUserId: props.ownerUserId,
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
}
