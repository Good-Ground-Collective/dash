import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import {
  type MissionChat,
  missionChatSchema,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { SampleMissionChats } from '#lib/objectives/__tests__/support/sample-mission-chats.ts';
import { MissionChatFacts } from '#lib/objectives/mission/chat/mission-chat-facts.ts';
import MissionRunFacts from '#lib/objectives-ui/mission-tab/MissionRunFacts.svelte';

/** The facts as drawn for a running mission chat that differs by `chat`. */
class Drawn {
  static of(chat: Partial<MissionChat>): string {
    return render(MissionRunFacts, {
      props: {
        facts: new MissionChatFacts({
          chat: {
            ...missionChatSchema.parse(SampleMissionChats.in('running')),
            ...chat,
          },
        }),
      },
    }).body;
  }
}

describe('MissionRunFacts', () => {
  it('shows the agent, bench, spend and one row per reviewer', () => {
    const html = Drawn.of({
      agentId: 'agent-1',
      agentName: 'Atlas',
      agentHue: 'violet',
      spendUsd: 1.25,
      trustedLogins: ['octocat', 'hubot'],
    });

    expect(html).toContain('Atlas');
    expect(html).toContain('data-hue="violet"');
    expect(html).toContain('Studio Mac');
    expect(html).toContain('$1.25');
    expect(html.match(/<dd class="reviewer/gu)).toHaveLength(2);
  });

  it('shows a dash for an agent or reviewers it does not have', () => {
    const html = Drawn.of({ agentId: null, trustedLogins: [] });

    expect(html).not.toContain('data-hue');
    expect(html.match(/—/gu)).toHaveLength(2);
  });
});
