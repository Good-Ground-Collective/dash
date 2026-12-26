import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HarnessPeople } from '#src/tasks/__tests__/support/people/harness-people.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';

const unknownId = '00000000-0000-4000-8000-00000000dead';
const question = 'Which queue?';
const stranger = '00000000-0000-4000-8000-0000000000a9';

let harness: TasksHarness;
let deskId: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  deskId = await harness.pairBench({ benchId: 'desk' });
});
afterEach(async () => {
  await harness.stop();
});

describe('POST /api/tasks', () => {
  it('creates a thread and a queued task on the named bench', async () => {
    const answer = await harness.createTask({
      question: '  Which queue?  ',
      benchId: deskId,
    });

    expect(answer.statusCode).toBe(201);
    expect(answer.body).toMatchObject({
      thread: { title: 'Which queue?', status: 'open' },
      task: { question, state: 'queued', benchId: deskId, questionId: null },
    });
  });

  it('refuses a question that is empty or over 4,000 characters', async () => {
    for (const text of ['   ', 'x'.repeat(4001)]) {
      const answer = await harness.createTask({
        question: text,
        benchId: deskId,
      });
      expect(answer.statusCode).toBe(400);
    }
  });

  it('answers 422 TASK_NO_BENCH without a bench and without a default', async () => {
    const answer = await harness.createTask({ question });

    expect(answer.statusCode).toBe(422);
    expect(answer.body).toMatchObject({ code: 'TASK_NO_BENCH' });
  });

  it('uses the default bench when none is named', async () => {
    await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      payload: { defaultBenchId: deskId },
    });

    const answer = await harness.createTask({ question });

    expect(answer.statusCode).toBe(201);
    expect(answer.body).toMatchObject({ task: { benchId: deskId } });
  });

  it('answers 422 TASK_BENCH_NOT_PAIRED for an owned bench without the task permission', async () => {
    const bare = await harness.pairBench({ benchId: 'bare', tasks: false });

    const answer = await harness.createTask({ question, benchId: bare });

    expect(answer.statusCode).toBe(422);
    expect(answer.body).toMatchObject({ code: 'TASK_BENCH_NOT_PAIRED' });
  });

  it('answers 404 for a bench of another workspace, and 401 without a sign-in', async () => {
    const outsider = await HarnessPeople.outsider(harness);
    const theirBench = await harness.pairBench({
      benchId: 'eve-desk',
      cookie: outsider.cookie,
    });
    await harness.world.moveBench({
      benchId: theirBench,
      workspaceId: outsider.workspaceId,
    });

    const foreign = await harness.createTask({ question, benchId: theirBench });
    const anonymous = await harness.createTask({ question, cookie: null });

    expect(foreign.statusCode).toBe(404);
    expect(anonymous.statusCode).toBe(401);
  });
});

describe('GET /api/tasks/threads', () => {
  it('lists threads most recently updated first, filtered by status, each with its latest task', async () => {
    const first = await harness.startedTask({ question, benchId: deskId });
    await harness.startedTask({ question: 'Second?', benchId: deskId });
    await harness.request({
      method: 'POST',
      url: `/api/tasks/threads/${first.threadId}/answered`,
    });

    const all = await harness.request({
      method: 'GET',
      url: '/api/tasks/threads',
    });
    const answered = await harness.request({
      method: 'GET',
      url: '/api/tasks/threads?status=answered',
    });

    expect(all.body).toMatchObject({
      threads: [
        { title: question, status: 'answered' },
        { title: 'Second?', latestTask: { state: 'queued' } },
      ],
    });
    expect(answered.body).toMatchObject({
      threads: [{ id: first.threadId }],
    });
  });

  it('shows none of its threads to another workspace and answers 404 for one', async () => {
    const { cookie } = await HarnessPeople.outsider(harness);
    const mine = await harness.startedTask({ question, benchId: deskId });

    const theirs = await harness.request({
      method: 'GET',
      url: `/api/tasks/threads/${mine.threadId}`,
      cookie,
    });
    const list = await harness.request({
      method: 'GET',
      url: '/api/tasks/threads',
      cookie,
    });

    expect(theirs.statusCode).toBe(404);
    expect(list.body).toEqual({ threads: [] });
  });
});

describe('POST /api/tasks/threads/:threadId/follow-ups', () => {
  it('reads a thread with its tasks, and a follow-up reopens an answered thread', async () => {
    const { threadId } = await harness.startedTask({
      question,
      benchId: deskId,
    });
    await harness.request({
      method: 'POST',
      url: `/api/tasks/threads/${threadId}/answered`,
    });

    const followUp = await harness.request({
      method: 'POST',
      url: `/api/tasks/threads/${threadId}/follow-ups`,
      payload: { question: 'And then?', benchId: deskId },
    });
    const detail = await harness.request({
      method: 'GET',
      url: `/api/tasks/threads/${threadId}`,
    });

    expect(followUp.statusCode).toBe(201);
    expect(followUp.body).toMatchObject({ origin: 'follow_up' });
    expect(detail.body).toMatchObject({
      thread: { status: 'open' },
      tasks: [{ question }, { question: 'And then?' }],
    });
  });

  it('answers 404 to another workspace for a follow-up and for marking answered', async () => {
    const { cookie } = await HarnessPeople.outsider(harness);
    const { threadId } = await harness.startedTask({
      question,
      benchId: deskId,
    });

    for (const action of ['follow-ups', 'answered']) {
      const answer = await harness.request({
        method: 'POST',
        url: `/api/tasks/threads/${threadId}/${action}`,
        payload: { question: 'And then?', benchId: deskId },
        cookie,
      });
      expect(answer.statusCode, action).toBe(404);
    }
  });
});

describe('the task routes', () => {
  it('cancels a queued task, then answers 409 when it has ended', async () => {
    const { taskId } = await harness.startedTask({
      question,
      benchId: deskId,
    });
    const url = `/api/tasks/${taskId}/cancel`;

    const first = await harness.request({ method: 'POST', url });
    const second = await harness.request({ method: 'POST', url });

    expect(first.body).toMatchObject({ state: 'cancelled' });
    expect(second.statusCode).toBe(409);
  });

  it('retries a cancelled task in its thread, and answers 409 for one that is queued', async () => {
    const { threadId, taskId } = await harness.startedTask({
      question,
      benchId: deskId,
    });
    const retry = {
      method: 'POST',
      url: `/api/tasks/${taskId}/retry`,
    } as const;
    const queuedRetry = await harness.request({ ...retry, payload: {} });
    await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/cancel`,
    });

    const retried = await harness.request({ ...retry, payload: {} });

    expect(queuedRetry.statusCode).toBe(409);
    expect(retried.statusCode).toBe(201);
    expect(retried.body).toMatchObject({
      origin: 'retry',
      threadId,
      state: 'queued',
    });
  });

  it("answers 404 to another workspace's task and an unknown one for cancel and retry", async () => {
    const outsider = await HarnessPeople.outsider(harness);
    const { taskId } = await harness.startedTask({
      question,
      benchId: deskId,
    });

    for (const [id, cookie] of [
      [taskId, outsider.cookie],
      [unknownId, harness.cookie],
    ] as const) {
      for (const action of ['cancel', 'retry']) {
        const answer = await harness.request({
          method: 'POST',
          url: `/api/tasks/${id}/${action}`,
          payload: {},
          cookie,
        });
        expect(answer.statusCode, action).toBe(404);
      }
    }
  });
});

describe('retrying with no body', () => {
  it('retries a cancelled task when the POST carries no payload', async () => {
    const { threadId, taskId } = await harness.startedTask({
      question,
      benchId: deskId,
    });
    await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/cancel`,
    });

    const retried = await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/retry`,
    });

    expect(retried.statusCode).toBe(201);
    expect(retried.body).toMatchObject({ origin: 'retry', threadId, question });
  });

  it('still honours a benchId sent in the body', async () => {
    const { taskId } = await harness.startedTask({
      question,
      benchId: deskId,
    });
    await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/cancel`,
    });
    const otherId = await harness.pairBench({ benchId: 'laptop' });

    const retried = await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/retry`,
      payload: { benchId: otherId },
    });

    expect(retried.statusCode).toBe(201);
    expect(retried.body).toMatchObject({ benchId: otherId });
  });
});

describe('the agent refusals of the task routes', () => {
  it('answers 404 to create, follow-up and retry as an unknown agent', async () => {
    const { threadId, taskId } = await harness.startedTask({
      question: 'Which queue?',
      benchId: deskId,
    });
    await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/cancel`,
    });
    const payload = { question: 'And why?', agentId: stranger };

    const answers = await Promise.all(
      [
        { url: '/api/tasks', payload },
        { url: `/api/tasks/threads/${threadId}/follow-ups`, payload },
        { url: `/api/tasks/${taskId}/retry`, payload: { agentId: stranger } },
      ].map((request) => harness.request({ method: 'POST', ...request })),
    );

    for (const answer of answers) {
      expect(answer).toMatchObject({
        statusCode: 404,
        body: { code: 'AGENT_PROFILE_NOT_FOUND' },
      });
    }
  });

  it('answers 409 for a bench the agent is not assigned to', async () => {
    const spareId = await harness.pairBench({ benchId: 'spare' });
    const agentId = harness.agents.add({
      benchIds: [spareId],
      defaultBenchId: spareId,
    });

    const answer = await harness.request({
      method: 'POST',
      url: '/api/tasks',
      payload: { question: 'Which queue?', benchId: deskId, agentId },
    });

    expect(answer).toMatchObject({
      statusCode: 409,
      body: { code: 'BENCH_NOT_ASSIGNED' },
    });
  });
});
