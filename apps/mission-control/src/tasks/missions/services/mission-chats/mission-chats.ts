import { z } from 'zod';

import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type {
  MissionChat,
  MissionChats,
} from '#src/missions/contracts/mission-chat.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { MissionTaskRepository } from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';

const storedMissionChatsPropsSchema = z.object({
  missions: z.custom<Pick<MissionTaskRepository, 'latestForObjective'>>(),
  agents: z.custom<Pick<AgentProfileLookup, 'namesFor'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
});

export class StoredMissionChats implements MissionChats {
  private readonly missions: Pick<MissionTaskRepository, 'latestForObjective'>;
  private readonly agents: Pick<AgentProfileLookup, 'namesFor'>;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;

  constructor(props: z.input<typeof storedMissionChatsPropsSchema>) {
    const parsed = storedMissionChatsPropsSchema.parse(props);
    this.missions = parsed.missions;
    this.agents = parsed.agents;
    this.principals = parsed.principals;
  }

  async forObjective(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<MissionChat | null> {
    const task = await this.missions.latestForObjective(props);
    if (task === null || task.mission === null) {
      return null;
    }

    const { agentId } = task;
    const agentName = await this.agentName(task);

    return {
      ...task.mission.settings,
      threadId: task.threadId,
      taskId: task.id,
      state: task.state,
      agentId,
      agentName,
      benchId: task.benchId,
      benchName: task.benchName,
      claudeTokenId: task.claudeTokenPinId,
      pausedAt: task.pausedAt?.toISOString() ?? null,
      pauseRequestedAt: task.pauseRequestedAt?.toISOString() ?? null,
      stopRequestedAt: task.stopRequestedAt?.toISOString() ?? null,
    };
  }

  /** The agent is one of the workspace of the task's bench, so it goes unnamed once that bench is removed. */
  private async agentName(task: Task): Promise<string | null> {
    const { agentId, benchId } = task;
    if (agentId === null || benchId === null) {
      return null;
    }

    const bench = await this.principals.find({ id: benchId });
    if (bench === null) {
      return null;
    }

    const names = await this.agents.namesFor({
      workspaceId: bench.workspaceId,
      agentProfileIds: [agentId],
    });
    return names.get(agentId) ?? null;
  }
}
