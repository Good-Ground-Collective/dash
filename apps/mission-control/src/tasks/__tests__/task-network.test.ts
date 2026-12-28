import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { createdTaskSchema } from '#src/tasks/contracts/task-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const question = 'Can you reach the registry?';

let harness: TasksHarness;
let deskId: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  deskId = await harness.pairBench({ benchId: 'desk' });
});
afterEach(async () => {
  await harness.stop();
});

/** Ada's chat started over the routes, on her desk bench. */
class ChatStart {
  static async ask(props: { network?: string; cookie?: string }) {
    await harness.reportChat(deskId);
    return harness.request({
      method: 'POST',
      url: '/api/tasks',
      payload: {
        question,
        kind: 'chat',
        benchId: deskId,
        network: props.network,
      },
      cookie: props.cookie,
    });
  }
}

describe('the network a task started over the routes may reach', () => {
  it.each([
    { sent: undefined, network: 'internet' },
    { sent: 'internet', network: 'internet' },
    { sent: 'local', network: 'local' },
  ])('stores $network for a chat sent $sent', async ({ sent, network }) => {
    const answer = await ChatStart.ask(
      sent === undefined ? {} : { network: sent },
    );

    expect(answer.body).toMatchObject({ task: { network } });
    await expect(
      harness.storedTask(harness.createdTaskId(answer)),
    ).resolves.toMatchObject({ network });
  });

  it('refuses a network it does not know', async () => {
    const answer = await ChatStart.ask({ network: 'lan' });

    expect(answer.statusCode).toBe(400);
  });

  it('refuses a service principal asking for local, and queues nothing', async () => {
    const cookie = await harness.accounts.forgeSession({ userId: deskId });

    const answer = await ChatStart.ask({ network: 'local', cookie });

    expect(answer.statusCode).toBe(401);
    await expect(
      harness.world.threads.list({ workspaceId: foundingWorkspaceId }),
    ).resolves.toEqual([]);
  });

  it('queues a follow-up for the internet, whatever its body says', async () => {
    const first = await ChatStart.ask({ network: 'local' });
    const { thread } = createdTaskSchema.parse(first.body);

    const answer = await harness.request({
      method: 'POST',
      url: `/api/tasks/threads/${thread.id}/follow-ups`,
      payload: { question: 'And then?', benchId: deskId, network: 'local' },
    });

    expect(answer.statusCode).toBe(201);
    expect(answer.body).toMatchObject({ network: 'internet' });
  });

  it.each([
    { name: 'no body', payload: {} },
    { name: 'a body asking for local', payload: { network: 'local' } },
  ])(
    'queues the retry of a local task for the internet, sent $name',
    async ({ payload }) => {
      const taskId = harness.createdTaskId(
        await ChatStart.ask({ network: 'local' }),
      );
      await harness.request({
        method: 'POST',
        url: `/api/tasks/${taskId}/cancel`,
      });

      const answer = await harness.request({
        method: 'POST',
        url: `/api/tasks/${taskId}/retry`,
        payload,
      });

      expect(answer.statusCode).toBe(201);
      expect(answer.body).toMatchObject({ network: 'internet' });
    },
  );
});
