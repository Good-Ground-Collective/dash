import { z } from 'zod';

import type {
  MissionChat,
  MissionChats,
} from '#src/missions/contracts/mission-chat.ts';

const stubMissionChatsPropsSchema = z.object({
  ownerUserId: z.custom<() => string>(),
  objectiveId: z.string(),
  chat: z.custom<MissionChat>(),
});

/** Answers one mission chat, to its owner and for its objective alone. */
export class StubMissionChats implements MissionChats {
  private readonly props: z.output<typeof stubMissionChatsPropsSchema>;

  constructor(props: z.input<typeof stubMissionChatsPropsSchema>) {
    this.props = stubMissionChatsPropsSchema.parse(props);
  }

  async forObjective(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<MissionChat | null> {
    return props.ownerUserId === this.props.ownerUserId() &&
      props.objectiveId === this.props.objectiveId
      ? this.props.chat
      : null;
  }

  static readonly CHAT: MissionChat = {
    threadId: '00000000-0000-4000-8000-0000000000a1',
    taskId: '00000000-0000-4000-8000-0000000000a2',
    state: 'running',
    agentId: '00000000-0000-4000-8000-0000000000a3',
    agentName: 'Robin',
    benchId: '00000000-0000-4000-8000-0000000000a4',
    benchName: 'desk-bench',
    claudeTokenId: null,
    trustedLogins: ['octocat'],
    baseBranch: 'main',
    ticketsInFlight: 2,
    pausedAt: null,
    pauseRequestedAt: '2026-12-05T10:00:00.000Z',
    stopRequestedAt: null,
  };
}
