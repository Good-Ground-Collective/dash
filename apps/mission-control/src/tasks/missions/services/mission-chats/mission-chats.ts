import { z } from 'zod';

import type { ClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { CharacterHueRegistry } from '#src/auth/definitions/character-hues/character-hues.ts';
import type {
  MissionChat,
  MissionChats,
} from '#src/missions/contracts/mission-chat.ts';
import type { MissionTaskRepository } from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';

const storedMissionChatsPropsSchema = z.object({
  missions: z.custom<Pick<MissionTaskRepository, 'latestForObjective'>>(),
  agents: z.custom<Pick<AgentProfileLookup, 'namesFor'>>(),
  tokens: z.custom<Pick<ClaudeTokenRepository, 'get'>>(),
  hues: z.custom<Pick<CharacterHueRegistry, 'forIdentifier'>>(),
});

export class StoredMissionChats implements MissionChats {
  private readonly missions: Pick<MissionTaskRepository, 'latestForObjective'>;
  private readonly agents: Pick<AgentProfileLookup, 'namesFor'>;
  private readonly tokens: Pick<ClaudeTokenRepository, 'get'>;
  private readonly hues: Pick<CharacterHueRegistry, 'forIdentifier'>;

  constructor(props: z.input<typeof storedMissionChatsPropsSchema>) {
    const parsed = storedMissionChatsPropsSchema.parse(props);
    this.missions = parsed.missions;
    this.agents = parsed.agents;
    this.tokens = parsed.tokens;
    this.hues = parsed.hues;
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
    const agentName = agentId === null ? null : (names.get(agentId) ?? null);
    const claudeTokenId =
      task.ownerUserId === props.readerUserId ? task.claudeTokenPinId : null;
    const token =
      claudeTokenId === null
        ? null
        : await this.tokens.get({
            ownerUserId: props.readerUserId,
            id: claudeTokenId,
          });

    return {
      ...task.mission.settings,
      threadId: task.threadId,
      taskId: task.id,
      state: task.state,
      agentId,
      agentName,
      agentHue:
        agentName === null ? 'neutral' : this.hues.forIdentifier(agentName),
      benchId: task.benchId,
      benchName: task.benchName,
      claudeTokenId,
      claudeTokenLabel: token?.label ?? null,
      spendUsd: task.costUsd ?? 0,
      pausedAt: task.pausedAt?.toISOString() ?? null,
      pauseRequestedAt: task.pauseRequestedAt?.toISOString() ?? null,
      stopRequestedAt: task.stopRequestedAt?.toISOString() ?? null,
    };
  }
}
