import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HarnessPeople } from '#src/tasks/__tests__/support/people/harness-people.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { ChatScenarios } from '#src/tasks/__tests__/support/chat/chat-scenarios.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { founding } from '#src/tasks/__tests__/support/task-fixtures.ts';

const unknownId = '00000000-0000-4000-8000-00000000dead';

let harness: TasksHarness;
let deskId: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  deskId = await harness.pairBench({ benchId: 'desk' });
});
afterEach(async () => {
  await harness.stop();
});

describe('POST /api/tasks with kind chat', () => {
  it('queues a chat on a bench that reports chat', async () => {
    await harness.reportChat(deskId);

    const answer = await harness.request({
      method: 'POST',
      url: '/api/tasks',
      payload: { kind: 'chat', question: 'Can you look?', benchId: deskId },
    });

    expect(answer.statusCode).toBe(201);
    expect(answer.body).toMatchObject({
      task: { kind: 'chat', state: 'queued', question: 'Can you look?' },
    });
  });

  it('answers 422 TASK_BENCH_CANNOT_CHAT for a bench that does not report chat, and queues nothing', async () => {
    const answer = await harness.request({
      method: 'POST',
      url: '/api/tasks',
      payload: { kind: 'chat', question: 'Can you look?', benchId: deskId },
    });

    expect(answer.statusCode).toBe(422);
    expect(answer.body).toMatchObject({ code: 'TASK_BENCH_CANNOT_CHAT' });
    expect(
      await harness.world.tasks.offers({ ...founding, benchId: deskId }, 10),
    ).toEqual([]);
  });

  it('keeps queuing research tasks when no kind is given', async () => {
    const answer = await harness.createTask({
      question: 'Which?',
      benchId: deskId,
    });

    expect(answer.body).toMatchObject({ task: { kind: 'research' } });
  });
});

describe('POST /api/tasks/:taskId/messages', () => {
  it('stores the owner’s line and a pending message', async () => {
    const { taskId } = await ChatScenarios.held(harness, deskId);
    const imageId = await harness.uploadedImage({ taskId });

    const answer = await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/messages`,
      payload: { text: '  And the tests?  ', imageIds: [imageId] },
    });

    expect(answer.statusCode).toBe(201);
    expect(answer.body).toMatchObject({
      seq: 1,
      role: 'owner',
      text: 'And the tests?',
      imageIds: [imageId],
    });
    expect(await ChatScenarios.pending(harness, taskId)).toMatchObject([
      { text: 'And the tests?', seq: 1 },
    ]);
    expect(harness.eventsOf('task.transcript-updated')).toMatchObject([
      { data: { taskId, seq: 1 } },
    ]);
  });

  it('queues a resumable chat again', async () => {
    const { taskId, claimId } = await ChatScenarios.held(harness, deskId);
    await harness.world.tasks.applyUpdate({
      ...founding,
      taskId,
      claimId,
      state: 'resumable',
      sessionId: 'session-1',
      now: new Date(),
    });

    await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/messages`,
      payload: { text: 'Back' },
    });

    expect(await harness.storedTask(taskId)).toMatchObject({
      state: 'queued',
      sessionId: 'session-1',
    });
  });
});

describe('POST /api/tasks/:taskId/messages refusals', () => {
  it('answers 404 for another workspace’s task and for none', async () => {
    const { cookie: outsiderCookie } = await HarnessPeople.outsider(harness);
    const { taskId } = await ChatScenarios.held(harness, deskId);

    const foreign = await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/messages`,
      payload: { text: 'Hi' },
      cookie: outsiderCookie,
    });
    const unknown = await harness.request({
      method: 'POST',
      url: `/api/tasks/${unknownId}/messages`,
      payload: { text: 'Hi' },
    });

    expect(foreign).toMatchObject({
      statusCode: 404,
      body: { code: 'TASK_NOT_FOUND' },
    });
    expect(unknown.statusCode).toBe(404);
    expect(await ChatScenarios.pending(harness, taskId)).toEqual([]);
  });

  it('answers 409 for an ended chat and for a task that is not a chat', async () => {
    const { taskId, claimId } = await ChatScenarios.held(harness, deskId);
    await harness.world.tasks.finish({
      ...founding,
      benchId: deskId,
      taskId,
      claimId,
      outcome: 'done',
      now: new Date(),
    });
    const research = await harness.startedTask({
      question: 'Which?',
      benchId: deskId,
    });

    const ended = await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/messages`,
      payload: { text: 'Hi' },
    });
    const notChat = await harness.request({
      method: 'POST',
      url: `/api/tasks/${research.taskId}/messages`,
      payload: { text: 'Hi' },
    });

    expect(ended).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_ALREADY_ENDED' },
    });
    expect(notChat).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_NOT_CHAT' },
    });
  });
});

describe('POST /api/tasks/:taskId/messages bodies', () => {
  it('refuses an empty message', async () => {
    const { taskId } = await ChatScenarios.held(harness, deskId);

    const answer = await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/messages`,
      payload: { text: '   ' },
    });

    expect(answer.statusCode).toBe(400);
  });
});

describe('POST /api/tasks/:taskId/interrupt', () => {
  it('sets a request the bench’s next messages read returns once', async () => {
    const { taskId, claimId } = await ChatScenarios.held(harness, deskId);

    const answer = await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/interrupt`,
    });

    expect(answer.statusCode).toBe(200);
    expect(
      (await harness.storedTask(taskId))?.interruptRequestedAt,
    ).not.toBeNull();
    expect(
      await harness.world.chatTasks.takeInterrupt({
        ...founding,
        taskId,
        claimId,
      }),
    ).toBe(true);
  });

  it('answers 404 for another workspace’s chat and 409 for an ended one', async () => {
    const { cookie: outsiderCookie } = await HarnessPeople.outsider(harness);
    const { taskId } = await ChatScenarios.held(harness, deskId);
    await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/cancel`,
    });
    await harness.world.tasks.failBySweep({
      taskId,
      reason: 'bench_lost',
      state: 'cancelled',
      now: new Date(),
    });

    const foreign = await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/interrupt`,
      cookie: outsiderCookie,
    });
    const ended = await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/interrupt`,
    });

    expect(foreign.statusCode).toBe(404);
    expect(ended).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_ALREADY_ENDED' },
    });
  });
});

describe('GET /api/tasks/:taskId/transcript', () => {
  it('pages the owner’s entries by seq', async () => {
    const { taskId } = await ChatScenarios.held(harness, deskId);
    for (const text of ['One', 'Two', 'Three']) {
      await harness.request({
        method: 'POST',
        url: `/api/tasks/${taskId}/messages`,
        payload: { text },
      });
    }

    const first = await harness.request({
      method: 'GET',
      url: `/api/tasks/${taskId}/transcript?limit=2`,
    });
    const rest = await harness.request({
      method: 'GET',
      url: `/api/tasks/${taskId}/transcript?afterSeq=2&limit=2`,
    });

    expect(first.body).toMatchObject({
      entries: [{ text: 'One' }, { text: 'Two' }],
      nextAfterSeq: 2,
    });
    expect(rest.body).toMatchObject({
      entries: [{ text: 'Three' }],
      nextAfterSeq: null,
    });
  });

  it('answers 404 for another workspace’s task', async () => {
    const { cookie: outsiderCookie } = await HarnessPeople.outsider(harness);
    const { taskId } = await ChatScenarios.held(harness, deskId);

    const answer = await harness.request({
      method: 'GET',
      url: `/api/tasks/${taskId}/transcript`,
      cookie: outsiderCookie,
    });

    expect(answer.statusCode).toBe(404);
  });
});

describe('GET /api/tasks/:taskId', () => {
  it('shows the open questions whose bench and session are the chat’s, and a change to them publishes a task change', async () => {
    const taskId = await ChatScenarios.running(harness, deskId, 'session-1');
    const mine = { principalId: deskId, sessionId: 'session-1' };
    const asked = AgentQuestionFixtures.recording(mine);
    await harness.questions.record(asked);
    await harness.questions.record(
      AgentQuestionFixtures.recording({
        principalId: deskId,
        sessionId: 'other-session',
      }),
    );
    const closed = AgentQuestionFixtures.recording(mine);
    await harness.questions.record(closed);
    await harness.questions.close(closed.id, 'withdrawn', 'terminal');
    const before = harness.eventsOf('task.updated').length;

    harness.liveEvents.publish({
      type: 'question.closed',
      audience: { kind: 'person', userId: harness.ownerId() },
      data: { sessionId: 'session-1', questionId: unknownId },
    });

    await vi.waitFor(() => {
      expect(harness.eventsOf('task.updated').length).toBeGreaterThan(before);
    });
    const answer = await harness.request({
      method: 'GET',
      url: `/api/tasks/${taskId}`,
    });
    expect(answer.body).toMatchObject({
      id: taskId,
      kind: 'chat',
      openQuestions: [{ questionId: asked.id, needsYouItemId: null }],
      questions: [
        {
          questionId: asked.id,
          status: 'open',
          header: 'Cache',
          text: 'Which approach should the widget cache use?',
        },
        { questionId: closed.id, status: 'withdrawn', answer: null },
      ],
    });
  });

  it('answers 404 for another workspace’s task', async () => {
    const { cookie: outsiderCookie } = await HarnessPeople.outsider(harness);
    const { taskId } = await ChatScenarios.held(harness, deskId);

    const answer = await harness.request({
      method: 'GET',
      url: `/api/tasks/${taskId}`,
      cookie: outsiderCookie,
    });

    expect(answer.statusCode).toBe(404);
  });
});
