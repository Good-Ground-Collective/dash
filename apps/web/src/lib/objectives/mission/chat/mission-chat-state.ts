import { z } from 'zod';
import type { AgentTone } from '#lib/agents/agent-wording.ts';
import {
  type MissionChat,
  missionChatSchema,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import {
  type MissionChatStanding,
  MissionWording,
} from '#lib/objectives/mission/mission-wording.ts';

export const missionChatStatePropsSchema = z.object({
  chat: missionChatSchema,
});

export type MissionChatStateProps = z.input<typeof missionChatStatePropsSchema>;

/** A mission started from Dash as the panel shows it: where it stands and what may be asked. */
export class MissionChatState {
  readonly standing: MissionChatStanding;
  readonly label: string;
  readonly tone: AgentTone;
  readonly href: string;
  readonly taskId: string;
  readonly agentName: string | null;
  readonly benchName: string;
  /** Whether the mission has not ended. */
  readonly open: boolean;
  readonly canPause: boolean;
  readonly canResume: boolean;
  readonly canStop: boolean;

  constructor(props: MissionChatStateProps) {
    const { chat } = missionChatStatePropsSchema.parse(props);
    this.standing = MissionChatState.standingOf(chat);
    this.label = MissionWording.chatLabel(this.standing);
    this.tone = MissionWording.chatTone(this.standing);
    this.href = `/tasks/${encodeURIComponent(chat.threadId)}`;
    this.taskId = chat.taskId;
    this.agentName = chat.agentName;
    this.benchName = chat.benchName;
    this.open = MissionChatState.isOpen(chat);
    this.canPause = this.standing === 'running';
    this.canResume = this.standing === 'paused';
    this.canStop = this.open && this.standing !== 'stopping';
  }

  /** Whether Start mission is offered: no mission was started here, or the last one ended. */
  static allowsStart(chat: MissionChat | null): boolean {
    return chat === null || !MissionChatState.isOpen(chat);
  }

  private static isOpen(chat: MissionChat): boolean {
    return !['done', 'failed', 'cancelled'].includes(chat.state);
  }

  private static standingOf(chat: MissionChat): MissionChatStanding {
    const { state } = chat;
    if (state === 'done' || state === 'failed' || state === 'cancelled') {
      return state;
    }
    if (chat.stopRequestedAt !== null) return 'stopping';
    if (chat.pausedAt !== null) return 'paused';
    if (chat.pauseRequestedAt !== null) return 'pausing';
    if (state === 'queued') return 'starting';
    return state === 'waiting_on_you' ? 'waiting' : state;
  }
}
