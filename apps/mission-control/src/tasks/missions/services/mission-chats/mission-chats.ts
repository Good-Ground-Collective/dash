import { z } from 'zod';

import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type {
  MissionChat,
  MissionChats,
} from '#src/missions/contracts/mission-chat.ts';
import type { MissionTaskRepository } from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';

const storedMissionChatsPropsSchema = z.object({
  missions: z.custom<Pick<MissionTaskRepository, 'latestForObjective'>>(),
  agents: z.custom<Pick<AgentProfileLookup, 'namesFor'>>(),
});

export class StoredMissionChats implements MissionChats {
  private readonly missions: Pick<MissionTaskRepository, 'latestForObjective'>;
  private readonly agents: Pick<AgentProfileLookup, 'namesFor'>;

  constructor(props: z.input<typeof storedMissionChatsPropsSchema>) {
    const parsed = storedMissionChatsPropsSchema.parse(props);
    this.missions = parsed.missions;
    this.agents = parsed.agents;
  }

  async forObjective(props: {
    readerUserId: string;
    workspaceId: string;
    objectiveId: string;
  }): Promise<MissionChat | null> {
    const task = await this.missions.latestForObjective(props);
    if (task === null || task.mission === null) {
      return null;
    }

    const { agentId } = task;
    const names = await this.agents.namesFor({
      workspaceId: task.workspaceId,
      agentProfileIds: agentId === null ? [] : [agentId],
    });

    return {
      ...task.mission.settings,
      threadId: task.threadId,
      taskId: task.id,
      state: task.state,
      agentId,
      agentName: agentId === null ? null : (names.get(agentId) ?? null),
      benchId: task.benchId,
      benchName: task.benchName,
      claudeTokenId:
        task.ownerUserId === props.readerUserId ? task.claudeTokenPinId : null,
      pausedAt: task.pausedAt?.toISOString() ?? null,
      pauseRequestedAt: task.pauseRequestedAt?.toISOString() ?? null,
      stopRequestedAt: task.stopRequestedAt?.toISOString() ?? null,
    };
  }
}
