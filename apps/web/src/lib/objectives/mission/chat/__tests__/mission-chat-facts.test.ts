import { describe, expect, it } from 'vitest';
import { missionChatSchema } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import { SampleMissionChats } from '#lib/objectives/__tests__/support/sample-mission-chats.ts';
import { SampleMissions } from '#lib/objectives/__tests__/support/sample-missions.ts';
import { MissionChatFacts } from '#lib/objectives/mission/chat/mission-chat-facts.ts';
import { ObjectiveMission } from '#lib/objectives/mission/objective-mission.ts';

describe('MissionChatFacts on an ObjectiveMission', () => {
  it('names the agent, bench, token, spend, reviewers and pause of its chat', () => {
    const chat = missionChatSchema.parse({
      ...SampleMissionChats.in('running'),
      agentId: 'agent-1',
      agentName: 'Atlas',
      agentHue: 'violet',
      benchId: 'bench-1',
      claudeTokenId: 'token-1',
      claudeTokenLabel: 'Personal',
      spendUsd: 1.25,
      trustedLogins: ['octocat'],
      pausedAt: '2026-12-05T10:00:00Z',
    });

    const mission = new ObjectiveMission({
      report: SampleMissions.running(),
      chat,
    });

    expect(mission).toMatchObject({
      agent: { id: 'agent-1', name: 'Atlas', hue: 'violet' },
      bench: { id: 'bench-1', name: 'Studio Mac' },
      token: { id: 'token-1', label: 'Personal' },
      spendUsd: 1.25,
      reviewers: ['octocat'],
      pausedAt: new Date('2026-12-05T10:00:00Z'),
    });
  });

  it('has no agent or token once the chat names neither', () => {
    const chat = missionChatSchema.parse(SampleMissionChats.in('running'));

    const mission = new ObjectiveMission({
      report: SampleMissions.running(),
      chat,
    });

    expect(mission).toMatchObject({
      agent: null,
      bench: { id: null, name: 'Studio Mac' },
      token: null,
      spendUsd: 0,
    });
  });

  it('has nothing to say without a chat', () => {
    const mission = new ObjectiveMission({ report: SampleMissions.running() });

    expect(mission).toMatchObject({
      agent: null,
      bench: null,
      token: null,
      spendUsd: null,
      reviewers: [],
      pausedAt: null,
    });
  });
});

describe('MissionChatFacts.localNetwork', () => {
  it.each([
    { sent: { network: 'local' }, local: true },
    { sent: { network: 'internet' }, local: false },
    { sent: { network: 'lan' }, local: false },
    { sent: {}, local: false },
  ])('is $local for a chat sent $sent', ({ sent, local }) => {
    const { network: _, ...chat } = SampleMissionChats.in('running');

    const facts = new MissionChatFacts({
      chat: missionChatSchema.parse({ ...chat, ...sent }),
    });

    expect(facts.localNetwork).toBe(local);
  });
});
