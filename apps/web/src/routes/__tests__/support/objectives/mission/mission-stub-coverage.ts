import { z } from 'zod';
import { missionChatSchema } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { MissionChatState } from '#lib/objectives/mission/chat/mission-chat-state.ts';
import type { MissionChatStub } from './mission-chat-stub.ts';

const coveredEpicIds = ['E_passkeys', 'E_billing'];

const cover = {
  kind: 'initiative',
  id: 'PVT_launch',
  title: 'Public launch',
} as const;

const propsSchema = z.object({
  chats: z.custom<Pick<MissionChatStub, 'chatOn'>>(),
});

interface CoveredRead {
  mission: object | null;
  missionChat: object | null;
}

/** Names the initiative on the mission read of an epic it covers, as Mission Control does. */
export class MissionStubCoverage {
  private readonly chats: Pick<MissionChatStub, 'chatOn'>;

  constructor(props: z.input<typeof propsSchema>) {
    this.chats = propsSchema.parse(props).chats;
  }

  /**
   * The `mission` and `missionChat` of the read of `id`: a covered epic's mission names the
   * initiative, and it shows the initiative's chat, when there is one, unless its own chat is
   * unended.
   */
  read(props: {
    id: string;
    mission: object | null;
    overInitiative: boolean;
  }): CoveredRead {
    const { id, mission } = props;
    const own = this.chats.chatOn(id);
    if (
      mission === null ||
      !props.overInitiative ||
      !MissionStubCoverage.covers(id)
    ) {
      return { mission, missionChat: own };
    }
    const covering = this.chats.chatOn(cover.id);
    const keepsOwn =
      covering === null ||
      (own !== null &&
        new MissionChatState({ chat: missionChatSchema.parse(own) }).open);
    return {
      mission: { ...mission, coveredBy: cover },
      missionChat: keepsOwn ? own : { ...covering, coveredBy: cover },
    };
  }

  static readonly STANDALONE_EPIC_ID = '10012';

  static covers(id: string): boolean {
    return coveredEpicIds.includes(id);
  }
}
