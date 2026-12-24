import { afterEach, describe, expect, it } from 'vitest';

import { missionIds } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { MissionsHarness } from '#src/missions/__tests__/support/missions-harness.ts';
import { StubMissionChats } from '#src/missions/__tests__/support/stub-mission-chats.ts';

let served: MissionsHarness;

afterEach(async () => {
  await served.stop();
});

const widgetsEpic = {
  nodeId: 'epicNode',
  url: 'https://github.com/example/widgets/issues/662',
};

class ChatServer {
  /** Mission Control where the signed-in owner, or `ownerUserId`, has a mission chat on the epic. */
  static async start(ownerUserId?: string): Promise<void> {
    served = await MissionsHarness.start({
      missionChats: new StubMissionChats({
        ownerUserId: () => ownerUserId ?? served.ownerId(),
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

  it('never answers another person’s chat', async () => {
    await ChatServer.start(missionIds.grace);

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
