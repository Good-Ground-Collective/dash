import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HarnessPeople } from '#src/tasks/__tests__/support/people/harness-people.ts';
import { ChatScenarios } from '#src/tasks/__tests__/support/chat/chat-scenarios.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { createdTaskSchema } from '#src/tasks/contracts/task-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let harness: TasksHarness;
let deskId: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  deskId = await harness.pairBench({ benchId: 'desk' });
});
afterEach(async () => {
  await harness.stop();
});

describe('a task route for someone without an active workspace', () => {
  it.each(['has left the workspace their session names', 'is in none'])(
    'answers 409 to someone who %s, creating no thread and queuing no task',
    async (situation) => {
      let cookie = harness.cookie;
      if (situation === 'is in none') {
        cookie = await harness.accounts.signIn({
          email: 'eve@example.com',
          inNoWorkspace: true,
        });
      } else {
        harness.accounts.tables.workspaceMember.splice(0);
      }

      const benches = await harness.request({
        method: 'GET',
        url: '/api/tasks/benches',
        cookie,
      });
      const created = await harness.createTask({
        question: 'Which queue?',
        benchId: deskId,
        cookie,
      });

      for (const answer of [benches, created]) {
        expect(answer).toMatchObject({
          statusCode: 409,
          body: { code: 'NO_ACTIVE_WORKSPACE' },
        });
      }
      expect(
        await harness.world.threads.list({ workspaceId: foundingWorkspaceId }),
      ).toEqual([]);
      expect(await harness.world.tasks.queuedWithBench()).toEqual([]);
    },
  );
});

describe('the task reads, after their reader leaves the workspace', () => {
  it('answer 409 NO_ACTIVE_WORKSPACE', async () => {
    const created = await harness.createTask({
      question: 'Which queue?',
      benchId: deskId,
    });
    const { task, thread } = createdTaskSchema.parse(created.body);
    harness.accounts.workspaces.removeMember({
      userId: harness.ownerId(),
      workspaceId: foundingWorkspaceId,
    });

    for (const url of [
      '/api/tasks/threads',
      `/api/tasks/threads/${thread.id}`,
      `/api/tasks/${task.id}`,
      '/objectives/I_epic/tasks',
    ]) {
      await expect(
        harness.request({ method: 'GET', url }),
      ).resolves.toMatchObject({
        statusCode: 409,
        body: { code: 'NO_ACTIVE_WORKSPACE' },
      });
    }
  });
});

describe('a task started after switching workspace', () => {
  it('is stored in the active workspace, thread and all', async () => {
    const { accounts, cookie, world } = harness;
    const { id: workspaceId } = await accounts.workspaces.create({
      name: 'Another workspace',
      ownerUserId: harness.ownerId(),
    });
    await accounts.auth.identity.switchWorkspace({
      headers: new Headers({ cookie }),
      workspaceId,
    });
    const benchId = await harness.pairBench({ benchId: 'laptop' });
    await world.moveBench({ benchId, workspaceId });

    const answer = await harness.createTask({ question: 'Why?', benchId });

    expect(answer.statusCode).toBe(201);
    const { task, thread } = createdTaskSchema.parse(answer.body);
    await expect(
      world.tasks.find({ workspaceId, taskId: task.id }),
    ).resolves.toMatchObject({ workspaceId });
    await expect(
      world.threads.find({ workspaceId, threadId: thread.id }),
    ).resolves.toMatchObject({ workspaceId });
  });
});

describe('stopping your own work after leaving the workspace', () => {
  it('cancels a queued agent task and names its agent', async () => {
    const agentId = harness.agents.add({ name: 'Researcher' });
    const created = await harness.request({
      method: 'POST',
      url: '/api/tasks',
      payload: { question: 'Which queue?', benchId: deskId, agentId },
    });
    const taskId = harness.createdTaskId(created);
    harness.accounts.workspaces.removeMember({
      userId: harness.ownerId(),
      workspaceId: foundingWorkspaceId,
    });

    await expect(
      harness.request({ method: 'POST', url: `/api/tasks/${taskId}/cancel` }),
    ).resolves.toMatchObject({
      statusCode: 200,
      body: { state: 'cancelled', agentId, agentName: 'Researcher' },
    });
    await expect(harness.storedTask(taskId)).resolves.toMatchObject({
      state: 'cancelled',
    });
  });

  it.each(['cancel', 'interrupt'] as const)(
    'asks the bench to %s a running chat',
    async (control) => {
      const { taskId } = await ChatScenarios.held(harness, deskId);
      harness.accounts.workspaces.removeMember({
        userId: harness.ownerId(),
        workspaceId: foundingWorkspaceId,
      });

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

  it('still answers 404 for a task of another workspace', async () => {
    const { taskId } = await harness.startedTask({
      question: 'Which queue?',
      benchId: deskId,
    });

    const { cookie } = await HarnessPeople.outsider(harness);

    await expect(
      harness.request({
        method: 'POST',
        url: `/api/tasks/${taskId}/cancel`,
        cookie,
      }),
    ).resolves.toMatchObject({ statusCode: 404 });
  });
});

describe('a colleague removed from the workspace', () => {
  it('is refused at every route at once, and still stops their own work', async () => {
    const { taskId } = await ChatScenarios.held(harness, deskId);
    const own = harness.createdTaskId(
      await harness.request({
        method: 'POST',
        url: '/api/tasks',
        payload: { kind: 'chat', question: 'Mine?', benchId: deskId },
        cookie: harness.otherCookie,
      }),
    );
    await harness.world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: deskId,
      taskId: own,
      now: new Date(),
    });
    harness.accounts.workspaces.removeMember({
      userId: harness.otherId(),
      workspaceId: foundingWorkspaceId,
    });
    const ask = (method: 'GET' | 'POST', url: string) =>
      harness.request({
        method,
        url,
        payload: method === 'GET' ? {} : { text: 'Hi' },
        cookie: harness.otherCookie,
      });

    const refused = await Promise.all([
      ask('GET', `/api/tasks/${taskId}`),
      ask('GET', `/api/tasks/${taskId}/transcript`),
      ask('GET', '/api/tasks/threads'),
      ask('GET', '/api/tasks/settings'),
      ask('POST', `/api/tasks/${taskId}/messages`),
      ask('POST', `/api/tasks/${taskId}/retry`),
    ]);
    const othersStop = await ask('POST', `/api/tasks/${taskId}/cancel`);
    const interrupted = await ask('POST', `/api/tasks/${own}/interrupt`);
    const cancelled = await ask('POST', `/api/tasks/${own}/cancel`);

    for (const answer of refused) {
      expect(answer).toMatchObject({
        statusCode: 409,
        body: { code: 'NO_ACTIVE_WORKSPACE' },
      });
    }
    expect(othersStop.statusCode).toBe(404);
    expect([interrupted.statusCode, cancelled.statusCode]).toEqual([200, 200]);
    expect((await harness.storedTask(taskId))?.cancelRequestedAt).toBeNull();
  });
});
