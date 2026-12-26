import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import {
  type MissionChat,
  missionChatSchema,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { SampleMissionChats } from '#lib/objectives/__tests__/support/sample-mission-chats.ts';
import type { MissionActivityState } from '#lib/objectives/mission/chat/mission-activity.ts';
import { MissionChatFacts } from '#lib/objectives/mission/chat/mission-chat-facts.ts';
import MissionStatusStrip from '#lib/objectives-ui/mission-tab/MissionStatusStrip.svelte';

/** The strip as drawn for a running mission chat that differs by `chat`. */
class Drawn {
  static of(
    activity: MissionActivityState | null,
    chat: Partial<MissionChat> = {},
  ): string {
    return render(MissionStatusStrip, {
      props: {
        facts: new MissionChatFacts({
          chat: {
            ...missionChatSchema.parse(SampleMissionChats.in('running')),
            ...chat,
          },
        }),
        activity,
      },
    }).body;
  }
}

describe('MissionStatusStrip', () => {
  it('shows the agent, the tool step, the bench and the token', () => {
    const html = Drawn.of(
      { kind: 'working', step: 'Bash' },
      {
        agentId: 'agent-1',
        agentName: 'Atlas',
        claudeTokenId: 'token-1',
        claudeTokenLabel: 'Personal',
      },
    );

    for (const text of ['Atlas', 'Bash', 'Studio Mac', 'Personal']) {
      expect(html, `wanted ${text} on the strip`).toContain(text);
    }
  });

  it('words a turn with no step, a finished turn and a paused mission', () => {
    expect(Drawn.of({ kind: 'working', step: null })).toContain('Working');
    expect(Drawn.of({ kind: 'waiting' })).toContain('Waiting');
    expect(Drawn.of({ kind: 'paused' })).toContain('Paused');
  });

  it('shows a dash for a token it does not have', () => {
    const html = Drawn.of(
      { kind: 'waiting' },
      { agentId: 'a', agentName: 'A' },
    );

    expect(html.match(/—/gu)).toHaveLength(1);
  });
});
