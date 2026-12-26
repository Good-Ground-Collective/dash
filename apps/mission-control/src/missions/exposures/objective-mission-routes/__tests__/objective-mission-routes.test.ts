import { afterEach, describe, expect, it } from 'vitest';

import type { MissionChats } from '#src/missions/contracts/mission-chat.ts';

import { characterHues } from '#src/auth/definitions/character-hues/character-hues.ts';
import { missionIds } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { MissionsHarness } from '#src/missions/__tests__/support/missions-harness.ts';
import { StubMissionChats } from '#src/missions/__tests__/support/stub-mission-chats.ts';
import { otherWorkspaceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: MissionsHarness;

afterEach(async () => {
  await served.stop();
});

const widgetsEpic = {
  nodeId: 'epicNode',
  url: 'https://github.com/example/widgets/issues/662',
};

class CoveredEpic {
  static project(nodeId: string, number: number) {
    return {
      nodeId,
      url: `https://github.com/orgs/example/projects/${String(number)}`,
    };
  }

  /** Mission Control where the widgets epic is in the roadmap and platform initiatives. */
  static async start(missionChats?: MissionChats): Promise<void> {
    served = await MissionsHarness.start(
      missionChats === undefined ? {} : { missionChats },
    );
    await served.trackObjectives({
      provider: 'github',
      epics: [widgetsEpic],
      initiatives: [
        CoveredEpic.project('roadmap', 4),
        CoveredEpic.project('platform', 5),
      ],
      placements: ['roadmap', 'platform'].map((initiativeNodeId) => ({
        initiativeNodeId,
        epicNodeId: widgetsEpic.nodeId,
      })),
    });
  }

  static async report(props: {
    project: string;
    emittedAt: string;
    workspaceId?: string;
  }): Promise<void> {
    const changes = {
      repository: 'example/widgets',
      scopeKind: 'initiative' as const,
      scopeId: props.project,
      emittedAt: props.emittedAt,
    };
    await served.keepStatus({
      changes,
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
    });
  }
}

const platform = {
  kind: 'initiative',
  id: 'platform',
  title: 'Objective platform',
};

describe('GET /objectives/:id/mission for an epic with no snapshot of its own', () => {
  it('answers the newest snapshot of the initiatives it is in, naming that one', async () => {
    await CoveredEpic.start();
    await CoveredEpic.report({
      project: '4',
      emittedAt: '2026-12-05T10:00:00Z',
    });
    await CoveredEpic.report({
      project: '5',
      emittedAt: '2026-12-05T11:00:00Z',
    });

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.body).toMatchObject({
      mission: {
        status: { scope: { kind: 'initiative', id: '5' } },
        coveredBy: platform,
      },
    });
  });

  it('answers the epic’s own snapshot with no cover when it has one', async () => {
    await CoveredEpic.start();
    await served.keepStatus({ changes: { repository: 'example/widgets' } });
    await CoveredEpic.report({
      project: '5',
      emittedAt: '2026-12-05T11:00:00Z',
    });

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.body).toMatchObject({
      mission: { status: { scope: { kind: 'epic' } }, coveredBy: null },
    });
  });
});

describe('GET /objectives/:id/mission initiative cover access', () => {
  it('never answers another workspace’s initiative snapshot', async () => {
    await CoveredEpic.start();
    await CoveredEpic.report({
      project: '5',
      emittedAt: '2026-12-05T11:00:00Z',
      workspaceId: otherWorkspaceId,
    });

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.body).toEqual({ mission: null, missionChat: null });
  });

  it('answers 404, not the initiative’s mission, for an epic of another workspace', async () => {
    served = await MissionsHarness.start();
    await served.trackObjectives({
      provider: 'github',
      epics: [widgetsEpic],
      initiatives: [CoveredEpic.project('platform', 5)],
      placements: [
        { initiativeNodeId: 'platform', epicNodeId: widgetsEpic.nodeId },
      ],
      connectedBy: missionIds.grace,
      workspaceId: otherWorkspaceId,
    });
    await CoveredEpic.report({
      project: '5',
      emittedAt: '2026-12-05T11:00:00Z',
    });

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.statusCode).toBe(404);
  });
});

describe('GET /objectives/:id/mission mission chat of a covered epic', () => {
  const chatOn = (objectiveId: string, chat = StubMissionChats.CHAT) =>
    new StubMissionChats({
      workspaceId: foundingWorkspaceId,
      objectiveId,
      chat,
    });

  it('answers the initiative’s chat, naming the initiative', async () => {
    await CoveredEpic.start(chatOn('platform'));
    await CoveredEpic.report({
      project: '5',
      emittedAt: '2026-12-05T11:00:00Z',
    });

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.body).toMatchObject({
      missionChat: { ...StubMissionChats.CHAT, coveredBy: platform },
    });
  });

  it('keeps the epic’s own unended chat over the initiative’s', async () => {
    await CoveredEpic.start(chatOn(widgetsEpic.nodeId));
    await CoveredEpic.report({
      project: '5',
      emittedAt: '2026-12-05T11:00:00Z',
    });

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.body['missionChat']).toEqual(StubMissionChats.CHAT);
  });
});

class ChatServer {
  /** Mission Control where the founding workspace, or `workspaceId`, has a chat on the epic. */
  static async start(workspaceId = foundingWorkspaceId): Promise<void> {
    served = await MissionsHarness.start({
      missionChats: new StubMissionChats({
        workspaceId,
        objectiveId: widgetsEpic.nodeId,
        chat: StubMissionChats.CHAT,
      }),
    });
    await served.trackObjectives({ provider: 'github', epics: [widgetsEpic] });
  }
}

describe('GET /objectives/:id/mission mission chat', () => {
  it('answers the chat before any snapshot is reported', async () => {
    await ChatServer.start();

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response).toEqual({
      statusCode: 200,
      body: { mission: null, missionChat: StubMissionChats.CHAT },
    });
  });

  it('answers the chat beside the snapshot', async () => {
    await ChatServer.start();
    await served.keepStatus({ changes: { repository: 'example/widgets' } });

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.body).toMatchObject({
      mission: { repository: 'example/widgets' },
      missionChat: StubMissionChats.CHAT,
    });
  });

  it('never answers another workspace’s chat', async () => {
    await ChatServer.start(otherWorkspaceId);

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.body).toEqual({ mission: null, missionChat: null });
  });

  it('answers 401 without a session though a chat exists', async () => {
    await ChatServer.start();

    const response = await served.objectiveMission({
      id: 'epicNode',
      cookie: null,
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('a person whose session names a workspace they have left', () => {
  it('answers 409 to reading the mission', async () => {
    await ChatServer.start();
    served.accounts.tables.workspaceMember.splice(0);

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.statusCode).toBe(409);
    expect(response.body).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
  });
});

describe('GET /objectives/:id/mission with a mission chat', () => {
  const read = {
    agentHue: characterHues.forIdentifier('Robin'),
    claudeTokenId: '00000000-0000-4000-8000-0000000000a9',
    claudeTokenLabel: 'Personal',
    spendUsd: 1.25,
  };
  const gone = { agentName: null, agentHue: 'neutral' as const };

  it.each([
    { scenario: 'a token the reader has', facts: read },
    {
      scenario: 'a removed token',
      facts: { ...read, claudeTokenId: null, claudeTokenLabel: null },
    },
    { scenario: 'a removed agent profile', facts: { ...read, ...gone } },
    { scenario: 'no agent', facts: { ...read, ...gone, agentId: null } },
  ])('answers the hue, spend and token of $scenario', async ({ facts }) => {
    await CoveredEpic.start(
      new StubMissionChats({
        workspaceId: foundingWorkspaceId,
        objectiveId: 'epicNode',
        chat: { ...StubMissionChats.CHAT, ...facts },
      }),
    );

    const response = await served.objectiveMission({ id: 'epicNode' });

    expect(response.body).toMatchObject({ missionChat: facts });
  });
});
