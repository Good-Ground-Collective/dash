import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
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

const views = z.object({
  task: z.object({ id: z.uuid(), threadId: z.uuid() }),
});

describe('the agent a task route presents', () => {
  it('presents a retry and a follow-up asked to run as the owner with no agent', async () => {
    const agentId = harness.agents.add({});
    const created = await harness.request({
      method: 'POST',
      url: '/api/tasks',
      payload: { question: 'Which queue?', benchId: deskId, agentId },
    });
    const { task } = views.parse(created.body);
    await harness.request({
      method: 'POST',
      url: `/api/tasks/${task.id}/cancel`,
    });
    await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      payload: { defaultBenchId: deskId },
    });

    const retried = await harness.request({
      method: 'POST',
      url: `/api/tasks/${task.id}/retry`,
      payload: { agentId: null },
    });
    const followedUp = await harness.request({
      method: 'POST',
      url: `/api/tasks/threads/${task.threadId}/follow-ups`,
      payload: { question: 'And why?', benchId: deskId, agentId: null },
    });

    const asOwner = {
      statusCode: 201,
      body: { agentId: null, agentName: null },
    };
    expect(retried).toMatchObject(asOwner);
    expect(followedUp).toMatchObject(asOwner);
  });
});

describe('the waiting an agent task route presents', () => {
  it('says a queued agent task waits for its bench until the bench reports agents', async () => {
    const agentId = harness.agents.add({});
    const own = await harness.createTask({
      question: 'As myself?',
      benchId: deskId,
    });
    const created = await harness.request({
      method: 'POST',
      url: '/api/tasks',
      payload: { question: 'Which queue?', benchId: deskId, agentId },
    });
    const url = `/api/tasks/${views.parse(created.body).task.id}`;

    await harness.report({
      benchPrincipalId: deskId,
      payload: { tasks: { ready: true, agents: true } },
    });
    const reported = await harness.request({ method: 'GET', url });

    expect(own.body).toMatchObject({ task: { waitingForBench: false } });
    expect(created.body).toMatchObject({ task: { waitingForBench: true } });
    expect(reported.body).toMatchObject({ waitingForBench: false });
  });
});

describe('the waiting a task with no agent presents', () => {
  it('says a queued task waits for its bench until the bench reports personal work', async () => {
    await harness.report({
      benchPrincipalId: deskId,
      payload: { tasks: { ready: true, agents: true } },
    });
    const created = await harness.createTask({
      question: 'As myself?',
      benchId: deskId,
    });
    const url = `/api/tasks/${views.parse(created.body).task.id}`;

    await harness.report({
      benchPrincipalId: deskId,
      payload: { tasks: { ready: true, personal: true } },
    });
    const reported = await harness.request({ method: 'GET', url });

    expect(created.body).toMatchObject({ task: { waitingForBench: true } });
    expect(reported.body).toMatchObject({ waitingForBench: false });
  });

  it('says it waits for a Claude token while its starter has none of their own that works', async () => {
    const created = await harness.createTask({
      question: 'As myself?',
      benchId: deskId,
    });
    const url = `/api/tasks/${views.parse(created.body).task.id}`;
    const { tokens } = harness.world.claudeTokens;
    const [held] = await tokens.list({ ownerUserId: harness.ownerId() });
    if (held === undefined) {
      throw new TypeError('The owner holds no token');
    }

    await tokens.remove({ ownerUserId: harness.ownerId(), id: held.id });
    const waiting = await harness.request({ method: 'GET', url });

    expect(created.body).toMatchObject({ task: { waitingFor: null } });
    expect(waiting.body).toMatchObject({ waitingFor: 'claude_token' });
  });
});

describe('the agent a task route presents on every route', () => {
  it('carries the agent through create, the thread, a follow-up and a retry', async () => {
    const agentId = harness.agents.add({
      name: 'Researcher',
    });
    const agent = { agentId, agentName: 'Researcher' };

    const created = await harness.request({
      method: 'POST',
      url: '/api/tasks',
      payload: { question: 'Which queue?', benchId: deskId, agentId },
    });
    const { task } = views.parse(created.body);
    const cancelled = await harness.request({
      method: 'POST',
      url: `/api/tasks/${task.id}/cancel`,
    });
    const retried = await harness.request({
      method: 'POST',
      url: `/api/tasks/${task.id}/retry`,
      payload: { benchId: deskId },
    });
    const followedUp = await harness.request({
      method: 'POST',
      url: `/api/tasks/threads/${task.threadId}/follow-ups`,
      payload: { question: 'And why?', benchId: deskId, agentId },
    });
    const detail = await harness.request({
      method: 'GET',
      url: `/api/tasks/threads/${task.threadId}`,
    });
    const listed = await harness.request({
      method: 'GET',
      url: '/api/tasks/threads',
    });
    const read = await harness.request({
      method: 'GET',
      url: `/api/tasks/${task.id}`,
    });

    expect(created.body).toMatchObject({ task: agent });
    expect(cancelled.body).toMatchObject(agent);
    expect(retried.body).toMatchObject(agent);
    expect(followedUp.body).toMatchObject(agent);
    expect(detail.body).toMatchObject({ tasks: [agent, agent, agent] });
    expect(listed.body).toMatchObject({ threads: [{ latestTask: agent }] });
    expect(read.body).toMatchObject(agent);
  });
});

describe('the task a thread route presents', () => {
  it('carries the question a task waiting on the person asked', async () => {
    const { threadId, taskId } = await harness.startedTask({
      question: 'Which queue?',
      benchId: deskId,
    });
    const claimed = await harness.world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: deskId,
      taskId,
      now: new Date(),
    });
    if (claimed.kind !== 'claimed') throw new Error('The task was not claimed');
    await harness.world.tasks.applyUpdate({
      workspaceId: foundingWorkspaceId,
      taskId,
      claimId: claimed.task.claimId ?? '',
      state: 'waiting_on_you',
      questionId: 'permission-question-1',
      now: new Date(),
    });

    const answer = await harness.request({
      method: 'GET',
      url: `/api/tasks/threads/${threadId}`,
    });

    expect(answer.statusCode).toBe(200);
    expect(answer.body).toMatchObject({
      tasks: [
        {
          id: taskId,
          state: 'waiting_on_you',
          questionId: 'permission-question-1',
        },
      ],
    });
  });
});

describe('the chat settings a chat route presents', () => {
  it('returns the stored model and effort, and null for a chat that stores neither', async () => {
    const chosen = { model: 'opus', effort: 'high' };
    const asked = {
      kind: 'chat',
      benchId: deskId,
      ownerUserId: harness.ownerId(),
    };
    const set = await TaskQueueing.queue(harness.world, {
      ...asked,
      ...chosen,
    });
    const unset = await TaskQueueing.queue(harness.world, asked);

    const ofSet = await harness.request({
      method: 'GET',
      url: `/api/tasks/${set.id}`,
    });
    const ofUnset = await harness.request({
      method: 'GET',
      url: `/api/tasks/${unset.id}`,
    });

    expect(ofSet.body).toMatchObject(chosen);
    expect(ofUnset.body).toMatchObject({ model: null, effort: null });
  });

  it('says its bench supports changing them only once the bench reports chatSettings', async () => {
    await harness.reportChat(deskId);
    const chat = await TaskQueueing.queue(harness.world, {
      kind: 'chat',
      benchId: deskId,
      ownerUserId: harness.ownerId(),
    });
    const read = () =>
      harness.request({ method: 'GET', url: `/api/tasks/${chat.id}` });

    const before = await read();
    await harness.report({
      benchPrincipalId: deskId,
      payload: {
        tasks: { ready: true, chat: true, chatSettings: true },
      },
    });
    const after = await read();

    expect(before.body).toMatchObject({ chatSettingsSupported: false });
    expect(after.body).toMatchObject({ chatSettingsSupported: true });
  });
});
