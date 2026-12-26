import { taskAssigned } from '@good-ground-collective/agentic-communication-standards';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BenchTasksHarness,
  type PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let harness: BenchTasksHarness;
let desk: PairedBench;

beforeEach(async () => {
  harness = await BenchTasksHarness.start();
  desk = await harness.pair({ name: 'desk', tasks: true });
});

afterEach(async () => {
  await harness.stop();
});

describe('who may call the bench task routes', () => {
  it('refuses a key without bench:tasks on every route', async () => {
    const unpaired = await harness.pair({ name: 'plain', tasks: false });

    const statuses = await harness.statusesOfEveryRoute({
      bench: unpaired,
    });

    expect(Object.values(statuses)).toEqual([403, 403, 403, 403, 403]);
  });

  it("refuses another bench's key on every route", async () => {
    const other = await harness.pair({ name: 'other', tasks: true });

    const statuses = await harness.statusesOfEveryRoute({
      bench: desk,
      headers: { authorization: other.authorization },
    });

    expect(Object.values(statuses)).toEqual([403, 403, 403, 403, 403]);
  });

  it("refuses a person's session on every route", async () => {
    const statuses = await harness.statusesOfEveryRoute({
      bench: desk,
      headers: { cookie: harness.cookie },
    });

    for (const [route, status] of Object.entries(statuses)) {
      expect([401, 403], route).toContain(status);
    }
  });
});

describe('the bench offers route', () => {
  it('lists queued tasks oldest first, up to the free slots, and the tasks held', async () => {
    const first = await harness.queued({ bench: desk });
    const second = await harness.queued({
      bench: desk,
      queuedAt: new Date('2026-03-01T10:00:00.000Z'),
    });
    await harness.queued({
      bench: desk,
      queuedAt: new Date('2026-03-01T11:00:00.000Z'),
    });
    const { claimId } = await harness.claimed({ bench: desk, task: first });

    const response = await harness.offers({ bench: desk });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      offers: [{ taskId: second.id, queuedAt: second.queuedAt.toISOString() }],
      held: [{ taskId: first.id, claimId }],
    });
  });
});

describe('the bench offers route for chats', () => {
  it('lists a chat that has not ended in every open state, a resumable one too, until it is cancelled', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    const running = await harness.offers({ bench: desk });

    await harness.update({
      bench: desk,
      taskId: task.id,
      claimId,
      payload: { state: 'resumable', sessionId: 'session-1' },
    });
    const resumable = await harness.offers({ bench: desk });
    await harness.world.tasks.cancelQueued({
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
      now: new Date(),
    });
    const cancelled = await harness.offers({ bench: desk });

    expect(running.body).toMatchObject({
      chats: [{ taskId: task.id, state: 'running' }],
    });
    expect(resumable.body).toMatchObject({
      held: [],
      capacity: 2,
      chats: [{ taskId: task.id, state: 'resumable' }],
    });
    expect(cancelled.body).toMatchObject({ chats: [] });
  });
});

describe('the bench claim route', () => {
  it('answers a task.assigned envelope under a new claim', async () => {
    const task = await harness.queued({ bench: desk });

    const response = await harness.claim({ bench: desk, taskId: task.id });

    expect(response.statusCode).toBe(200);
    const message = taskAssigned.schema.parse(response.body);
    expect(message.payload).toMatchObject({
      taskId: task.id,
      ownerId: harness.ownerUserId,
      question: task.question,
    });
    expect(await harness.stored(task.id)).toMatchObject({
      state: 'running',
      claimId: message.payload.claimId,
    });
  });
});

describe('a bench claim that is refused', () => {
  it('answers 409 TASK_NOT_CLAIMABLE for a task that is taken', async () => {
    const { task } = await harness.claimed({ bench: desk });

    const response = await harness.claim({ bench: desk, taskId: task.id });

    expect(response).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_NOT_CLAIMABLE' },
    });
  });

  it('answers 409 TASK_NOT_CLAIMABLE for a task that was cancelled', async () => {
    const task = await harness.queued({ bench: desk });
    await harness.world.tasks.cancelQueued({
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
      now: new Date(),
    });

    const response = await harness.claim({ bench: desk, taskId: task.id });

    expect(response).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_NOT_CLAIMABLE' },
    });
  });

  it("answers 409 TASK_NOT_CLAIMABLE for another bench's task", async () => {
    const other = await harness.pair({ name: 'other', tasks: true });
    const task = await harness.queued({ bench: desk });

    const response = await harness.claim({ bench: other, taskId: task.id });

    expect(response).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_NOT_CLAIMABLE' },
    });
  });

  it('answers 409 TASK_NOT_CLAIMABLE for a third running task', async () => {
    await harness.claimed({ bench: desk });
    await harness.claimed({ bench: desk });
    const third = await harness.queued({ bench: desk });

    const response = await harness.claim({ bench: desk, taskId: third.id });

    expect(response).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_NOT_CLAIMABLE' },
    });
  });

  it('gives one of two benches racing for a task the claim', async () => {
    const other = await harness.pair({ name: 'other', tasks: true });
    const task = await harness.queued({ bench: desk });

    const answers = await Promise.all([
      harness.claim({ bench: desk, taskId: task.id }),
      harness.claim({ bench: other, taskId: task.id }),
    ]);

    expect(answers.map((answer) => answer.statusCode).toSorted()).toEqual([
      200, 409,
    ]);
  });
});

describe('the bench lease route', () => {
  it('renews the lease and says whether a cancel was requested', async () => {
    const { task, claimId } = await harness.claimed({ bench: desk });
    const first = await harness.lease({
      bench: desk,
      taskId: task.id,
      claimId,
    });
    await harness.world.tasks.requestCancel({
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
      now: new Date(),
    });

    const second = await harness.lease({
      bench: desk,
      taskId: task.id,
      claimId,
    });

    expect(first).toMatchObject({
      statusCode: 200,
      body: { cancelRequested: false },
    });
    expect(second).toMatchObject({
      statusCode: 200,
      body: { cancelRequested: true, leaseExpiresAt: expect.any(String) },
    });
  });
});
