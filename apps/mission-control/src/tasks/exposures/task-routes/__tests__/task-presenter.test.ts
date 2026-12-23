import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';

let harness: TasksHarness;
let deskId: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  deskId = await harness.pairBench({ benchId: 'desk' });
});
afterEach(async () => {
  await harness.stop();
});

const stranger = '00000000-0000-4000-8000-0000000000a9';
const views = z.object({
  task: z.object({ id: z.uuid(), threadId: z.uuid() }),
});

describe('the agent a task route presents', () => {
  it('carries the agent through create, the thread, a follow-up and a retry', async () => {
    const agentId = harness.agents.add({
      ownerUserId: harness.ownerId(),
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
      ownerUserId: harness.ownerId(),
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

describe('the task a thread route presents', () => {
  it('carries the question a task waiting on the person asked', async () => {
    const { threadId, taskId } = await harness.startedTask({
      question: 'Which queue?',
      benchId: deskId,
    });
    const claimed = await harness.world.tasks.claim({
      benchId: deskId,
      taskId,
      now: new Date(),
    });
    if (claimed.kind !== 'claimed') throw new Error('The task was not claimed');
    await harness.world.tasks.applyUpdate({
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
