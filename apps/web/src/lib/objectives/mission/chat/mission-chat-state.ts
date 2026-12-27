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

const endedStates = ['done', 'failed', 'cancelled'] as const;

export const missionChatStatePropsSchema = z.object({
  chat: missionChatSchema,
  wait: z
    .string()
    .nullable()
    .default(null)
    .describe('What a starting mission waits for, said in place of Starting.'),
  failure: z
    .string()
    .nullable()
    .default(null)
    .describe('Why a failed mission failed, said in place of Failed.'),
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
    const { chat, wait, failure } = missionChatStatePropsSchema.parse(props);
    this.standing = MissionChatState.standingOf(chat);
    this.label = MissionChatState.labelOf({
      standing: this.standing,
      wait,
      failure,
    });
    this.tone = MissionWording.chatTone(this.standing);
    this.href = `/tasks/${encodeURIComponent(chat.threadId)}`;
    this.taskId = chat.taskId;
    this.agentName = chat.agentName;
    this.benchName = chat.benchName;
    this.open = MissionChatState.endedStateOf(chat) === undefined;
    this.canPause = this.standing === 'running';
    this.canResume = this.standing === 'paused';
    this.canStop = this.open && this.standing !== 'stopping';
  }

  private static labelOf(props: {
    standing: MissionChatStanding;
    wait: string | null;
    failure: string | null;
  }): string {
    const { standing } = props;
    const told = new Map<MissionChatStanding, string | null>([
      ['starting', props.wait],
      ['failed', props.failure],
    ]).get(standing);
    return told ?? MissionWording.chatLabel(standing);
  }

  private static endedStateOf(chat: MissionChat) {
    return endedStates.find((ended) => ended === chat.state);
  }

  private static standingOf(chat: MissionChat): MissionChatStanding {
    const ended = MissionChatState.endedStateOf(chat);
    if (ended !== undefined) return ended;
    if (chat.stopRequestedAt !== null) return 'stopping';
    if (chat.pausedAt !== null) return 'paused';
    if (chat.pauseRequestedAt !== null) return 'pausing';
    if (chat.state === 'queued') return 'starting';
    return chat.state === 'waiting_on_you' ? 'waiting' : chat.state;
  }
}
