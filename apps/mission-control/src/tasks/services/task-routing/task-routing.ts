import { z } from 'zod';

import { AgentProfileNotFoundError } from '#src/agent-profiles/errors.ts';
import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { AssignedAgentProfile } from '#src/agent-profiles/services/agent-profile-lookup/assigned-agent-profile.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import { TaskBenchNotAssignedError } from '#src/tasks/errors.ts';
import type { OwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import type { TaskRoute } from '#src/tasks/services/task-routing/task-route.ts';

const agentTaskRoutingPropsSchema = z.object({
  benches: z.custom<Pick<OwnedTaskBenches, 'choose'>>(),
  agents: z.custom<AgentProfileLookup>(),
});

export interface TaskRouting {
  /**
   * Picks the bench for a task owned by `workOwnerId`, its original starter. `benchId` is what the person asked for; `previousBenchId` is where the work ran before, kept when the agent may still run there.
   *
   * An agent with no bench to keep goes to its default bench, else the person's. An agent with assigned benches runs only on one of them, however the bench was chosen. Rejects with `AgentProfileNotFoundError` for an agent that is archived, unknown or another workspace's, with `TaskBenchNotAssignedError` when the bench, named or a default, is outside the agent's assigned benches, and as `OwnedTaskBenches.choose` does.
   */
  route(
    props: TaskRequester & {
      agentId: string | null;
      workOwnerId: string;
      benchId?: string | undefined;
      previousBenchId?: string | null | undefined;
    },
  ): Promise<TaskRoute>;
}

export class AgentTaskRouting implements TaskRouting {
  private readonly benches: Pick<OwnedTaskBenches, 'choose'>;
  private readonly agents: AgentProfileLookup;

  constructor(props: z.input<typeof agentTaskRoutingPropsSchema>) {
    const parsed = agentTaskRoutingPropsSchema.parse(props);
    this.benches = parsed.benches;
    this.agents = parsed.agents;
  }

  async route(
    props: TaskRequester & {
      agentId: string | null;
      workOwnerId: string;
      benchId?: string | undefined;
      previousBenchId?: string | null | undefined;
    },
  ): Promise<TaskRoute> {
    const { userId, workspaceId, workOwnerId, agentId, benchId } = props;
    const previous = props.previousBenchId ?? undefined;
    if (agentId === null) {
      const bench = await this.benches.choose({
        userId,
        workspaceId,
        workOwnerId,
        benchId: benchId ?? previous,
      });
      return { agentId, bench };
    }

    const agent = await this.usableAgent({ workspaceId, agentId });
    const bench = await this.benches.choose({
      userId,
      workspaceId,
      workOwnerId,
      benchId: benchId ?? AgentTaskRouting.preferred({ agent, previous }),
    });
    if (!AgentTaskRouting.mayRunOn(agent, bench.id)) {
      throw new TaskBenchNotAssignedError({ benchId: bench.id });
    }
    return { agentId, bench };
  }

  private async usableAgent(props: {
    workspaceId: string;
    agentId: string;
  }): Promise<AssignedAgentProfile> {
    const agent = await this.agents.forWorkspace({
      workspaceId: props.workspaceId,
      agentProfileId: props.agentId,
    });
    if (agent === null || agent.archived) {
      throw new AgentProfileNotFoundError({ agentProfileId: props.agentId });
    }
    return agent;
  }

  private static mayRunOn(
    agent: AssignedAgentProfile,
    benchId: string,
  ): boolean {
    return (
      agent.benches.length === 0 ||
      agent.benches.some((bench) => bench.benchId === benchId)
    );
  }

  private static preferred(props: {
    agent: AssignedAgentProfile;
    previous: string | undefined;
  }): string | undefined {
    const { agent, previous } = props;
    if (previous !== undefined && AgentTaskRouting.mayRunOn(agent, previous)) {
      return previous;
    }
    return agent.benches.find((bench) => bench.isDefault)?.benchId;
  }
}
