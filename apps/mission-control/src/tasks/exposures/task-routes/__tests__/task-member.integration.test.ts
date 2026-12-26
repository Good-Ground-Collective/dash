import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HarnessPeople } from '#src/tasks/__tests__/support/people/harness-people.ts';
import { ChatScenarios } from '#src/tasks/__tests__/support/chat/chat-scenarios.ts';
import { TaskImageFixtures } from '#src/tasks/__tests__/support/images/task-image-fixtures.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let harness: TasksHarness;
let taskId: string;
let threadId: string;
let imageUrl: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  const deskId = await harness.pairBench({ benchId: 'desk' });
  ({ taskId } = await ChatScenarios.held(harness, deskId));
  threadId = (await harness.storedTask(taskId))?.threadId ?? '';
  const sent = await TaskImageFixtures.png(1);
  await harness.putImage({ taskId, body: sent });
  imageUrl = `/api/tasks/${taskId}/images/${TaskImageFixtures.sha256(sent)}`;
});
afterEach(async () => {
  await harness.stop();
});

/** The owner's chat in the founding workspace, asked about over its routes. */
class OwnedChat {
  static reads(): string[] {
    return [
      `/api/tasks/threads/${threadId}`,
      `/api/tasks/${taskId}`,
      `/api/tasks/${taskId}/transcript`,
      imageUrl,
    ];
  }

  static writes(): { url: string; payload: object }[] {
    return [
      {
        url: `/api/tasks/threads/${threadId}/follow-ups`,
        payload: { question: 'And then?' },
      },
      { url: `/api/tasks/threads/${threadId}/answered`, payload: {} },
      { url: `/api/tasks/${taskId}/retry`, payload: {} },
      { url: `/api/tasks/${taskId}/messages`, payload: { text: 'Hi' } },
    ];
  }

  /** Every read and write of the chat, then its image upload, as `cookie`. */
  static async askedBy(cookie: string): Promise<number[]> {
    const reads = OwnedChat.reads().map((url) =>
      harness.request({ method: 'GET', url, cookie }),
    );
    const writes = OwnedChat.writes().map((write) =>
      harness.request({ method: 'POST', ...write, cookie }),
    );
    const upload = harness.putImage({
      taskId,
      body: await TaskImageFixtures.png(0),
      cookie,
    });
    const answers = await Promise.all([...reads, ...writes, upload]);
    return answers.map((answer) => answer.statusCode);
  }

  static async switchAway(): Promise<void> {
    const workspace = await harness.accounts.workspaces.create({
      name: 'Another workspace',
      ownerUserId: harness.ownerId(),
    });
    await harness.accounts.auth.identity.switchWorkspace({
      headers: new Headers({ cookie: harness.cookie }),
      workspaceId: workspace.id,
    });
  }

  static leave(): void {
    harness.accounts.workspaces.removeMember({
      userId: harness.ownerId(),
      workspaceId: foundingWorkspaceId,
    });
  }
}

describe('the task routes of one workspace, asked from another', () => {
  it('give the person their image while the chat’s workspace is active', async () => {
    const answer = await harness.app.inject({
      method: 'GET',
      url: imageUrl,
      headers: { cookie: harness.cookie },
    });

    expect(answer.statusCode).toBe(200);
  });

  it('answer 404 to the person who switched, and list nothing', async () => {
    await OwnedChat.switchAway();

    expect(new Set(await OwnedChat.askedBy(harness.cookie))).toEqual(
      new Set([404]),
    );
    await expect(
      harness.request({ method: 'GET', url: '/api/tasks/threads' }),
    ).resolves.toMatchObject({ statusCode: 200, body: { threads: [] } });
  });

  it('answer 404 to a member of another workspace', async () => {
    const { cookie } = await HarnessPeople.outsider(harness);

    expect(new Set(await OwnedChat.askedBy(cookie))).toEqual(new Set([404]));
    for (const control of ['cancel', 'interrupt']) {
      await expect(
        harness.request({
          method: 'POST',
          url: `/api/tasks/${taskId}/${control}`,
          cookie,
        }),
      ).resolves.toMatchObject({ statusCode: 404 });
    }
    await expect(harness.storedTask(taskId)).resolves.toMatchObject({
      cancelRequestedAt: null,
      interruptRequestedAt: null,
    });
  });

  it('answer 409 to every read and write of someone who has left', async () => {
    OwnedChat.leave();

    expect(new Set(await OwnedChat.askedBy(harness.cookie))).toEqual(
      new Set([409]),
    );
  });
});

describe('stopping your own work from another workspace', () => {
  it.each(['cancel', 'interrupt'] as const)(
    'asks the bench to %s the chat',
    async (control) => {
      await OwnedChat.switchAway();

      await expect(
        harness.request({
          method: 'POST',
          url: `/api/tasks/${taskId}/${control}`,
        }),
      ).resolves.toMatchObject({ statusCode: 200 });
      const requestedAt =
        control === 'cancel' ? 'cancelRequestedAt' : 'interruptRequestedAt';
      await expect(harness.storedTask(taskId)).resolves.toMatchObject({
        [requestedAt]: expect.any(Date),
      });
    },
  );
});
