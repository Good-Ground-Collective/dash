import { taskAssigned } from '@good-ground-collective/agentic-communication-standards';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BenchOfferCases } from '#src/tasks/__tests__/support/cases/bench-slots/bench-offer-cases.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import {
  TaskLeaseLostError,
  TaskNotClaimableError,
} from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let services: TaskServicesWorld;
beforeEach(() => {
  services = new TaskServicesWorld();
  services.startClock();
});
afterEach(() => {
  vi.useRealTimers();
});

const bench = taskIds.deskBench;
const unknownClaim = '00000000-0000-4000-8000-0000000000ab';

describe('LeasedBenchTaskQueue claims', () => {
  it('builds a task.assigned message with the claim, the lease and the limits', async () => {
    const queued = await services.asked();

    const message = await services.benchQueue.claim({
      benchId: bench,
      taskId: queued.id,
    });

    expect(taskAssigned.schema.safeParse(message).success).toBe(true);
    expect(message.payload).toMatchObject({
      taskId: queued.id,
      threadId: queued.threadId,
      ownerId: taskIds.ada,
      kind: 'research',
      question: queued.question,
      earlier: [],
      leaseExpiresAt: new Date(
        services.clock.now().getTime() + taskLimits.leaseTtlMs,
      ).toISOString(),
      limits: { maxRunSeconds: 1800, permissionWaitSeconds: 900 },
    });
  });

  it('refuses a task that is taken, another bench’s, or past the bench’s two slots', async () => {
    const first = await services.asked({ question: 'One' });
    const second = await services.asked({ question: 'Two' });
    const third = await services.asked({ question: 'Three' });
    await services.benchQueue.claim({ benchId: bench, taskId: first.id });
    await services.benchQueue.claim({ benchId: bench, taskId: second.id });

    await expect(
      services.benchQueue.claim({ benchId: bench, taskId: first.id }),
    ).rejects.toThrow(TaskNotClaimableError);
    await expect(
      services.benchQueue.claim({ benchId: bench, taskId: third.id }),
    ).rejects.toThrow(TaskNotClaimableError);
    await expect(
      services.benchQueue.claim({
        benchId: taskIds.spareBench,
        taskId: third.id,
      }),
    ).rejects.toThrow(TaskNotClaimableError);
  });
});

describe('LeasedBenchTaskQueue offers', () => {
  it('offers the oldest queued tasks up to the free slots and lists what it holds', async () => {
    const first = await services.asked({ question: 'One' });
    services.clock.advance(1000);
    const second = await services.asked({ question: 'Two' });
    services.clock.advance(1000);
    await services.asked({ question: 'Three' });

    const before = await services.benchQueue.offers({ benchId: bench });
    expect(before.offers.map((offer) => offer.taskId)).toEqual([
      first.id,
      second.id,
    ]);
    expect(before.held).toEqual([]);

    const message = await services.benchQueue.claim({
      benchId: bench,
      taskId: first.id,
    });
    const after = await services.benchQueue.offers({ benchId: bench });

    expect(after.offers.map((offer) => offer.taskId)).toEqual([second.id]);
    expect(after.held).toEqual([
      { taskId: first.id, claimId: message.payload.claimId },
    ]);
  });
});

BenchOfferCases.define(() => services);

describe('LeasedBenchTaskQueue leases', () => {
  it('renews under the claim and refuses a stale or foreign claim', async () => {
    const { task, claimId } = await services.claimed();
    services.clock.advance(30_000);

    const grant = await services.benchQueue.renew({
      benchId: bench,
      taskId: task.id,
      claimId,
    });

    expect(grant).toEqual({
      leaseExpiresAt: new Date(
        services.clock.now().getTime() + taskLimits.leaseTtlMs,
      ),
      cancelRequested: false,
    });
    await expect(
      services.benchQueue.renew({
        benchId: bench,
        taskId: task.id,
        claimId: unknownClaim,
      }),
    ).rejects.toThrow(TaskLeaseLostError);
    await expect(
      services.benchQueue.renew({
        benchId: taskIds.spareBench,
        taskId: task.id,
        claimId,
      }),
    ).rejects.toThrow(TaskLeaseLostError);
  });

  it('announces a reported state once, and not a repeat of it', async () => {
    const { task, claimId } = await services.claimed();
    const update = {
      benchId: bench,
      taskId: task.id,
      claimId,
      state: 'waiting_on_you',
      questionId: 'question-1',
      seq: 1,
    } as const;

    await services.benchQueue.update(update);
    await services.benchQueue.update({ ...update, seq: 2 });
    await services.benchQueue.update({ ...update, state: 'running', seq: 3 });

    expect(services.heard.changes.map((change) => change.state)).toEqual([
      'queued',
      'running',
      'waiting_on_you',
      'running',
    ]);
  });
});

describe('LeasedBenchTaskQueue endings', () => {
  it('ends a task once, answers a repeat as it ended, and refuses a stale claim', async () => {
    const { task, claimId } = await services.claimed();
    const ending = {
      benchId: bench,
      taskId: task.id,
      claimId,
      outcome: 'done',
      answer: 'Use a row queue.',
    } as const;

    const ended = await services.benchQueue.finish(ending);
    const repeated = await services.benchQueue.finish(ending);

    expect(ended).toMatchObject({ state: 'done', answer: 'Use a row queue.' });
    expect(repeated).toEqual(ended);
    expect(services.heard.endings).toEqual([
      { taskId: task.id, state: 'done' },
    ]);
    await expect(
      services.benchQueue.finish({ ...ending, claimId: unknownClaim }),
    ).rejects.toThrow(TaskLeaseLostError);
    await expect(
      services.benchQueue.finish({ ...ending, benchId: taskIds.spareBench }),
    ).rejects.toThrow(TaskLeaseLostError);
  });

  it('lets a bench holding another task’s claim id neither end it nor announce it', async () => {
    const { task, claimId } = await services.claimed();
    const announced = services.heard.changes.length;

    await expect(
      services.benchQueue.finish({
        benchId: taskIds.spareBench,
        taskId: task.id,
        claimId,
        outcome: 'done',
        answer: 'Not mine.',
      }),
    ).rejects.toThrow(TaskLeaseLostError);

    expect(await services.stored(task.id)).toMatchObject({
      state: 'running',
      claimId,
      endedAt: null,
      answer: null,
    });
    expect(services.heard.changes).toHaveLength(announced);
    expect(services.heard.endings).toEqual([]);
  });
});

describe('LeasedBenchTaskQueue concurrent endings', () => {
  it('records one ending when the bench reports the same ending twice at once', async () => {
    const { task, claimId } = await services.claimed();
    const ending = {
      benchId: bench,
      taskId: task.id,
      claimId,
      outcome: 'done',
      answer: 'Use a row queue.',
    } as const;

    await Promise.all([
      services.benchQueue.finish(ending),
      services.benchQueue.finish(ending),
    ]);

    expect(services.heard.endings).toEqual([
      { taskId: task.id, state: 'done' },
    ]);
  });
});

describe('LeasedBenchTaskQueue agent tasks', () => {
  it('offers and hands an agent task only to a bench that runs agents', async () => {
    const agentId = services.agents.add({ ownerUserId: taskIds.ada });
    await services.world.claudeTokens.lend({ agentId });
    const { task } = await services.queue.create({
      ownerUserId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      question: 'As the researcher?',
      benchId: bench,
      agentId,
    });

    const before = await services.benchQueue.offers({ benchId: bench });
    await expect(
      services.benchQueue.claim({ benchId: bench, taskId: task.id }),
    ).rejects.toThrow(TaskNotClaimableError);
    services.capableBenches.allowAgents(bench);
    const after = await services.benchQueue.offers({ benchId: bench });

    expect(before.offers).toEqual([]);
    expect(await services.stored(task.id)).toMatchObject({ state: 'queued' });
    expect(after.offers.map((offer) => offer.taskId)).toEqual([task.id]);
  });
});

describe('LeasedBenchTaskQueue chats', () => {
  it('offers a queued chat only while the bench reports chat', async () => {
    const chat = await services.chatAsked();
    services.capableBenches.revokeChat(bench);

    expect(
      (await services.benchQueue.offers({ benchId: bench })).offers,
    ).toEqual([]);
    await expect(
      services.benchQueue.claim({ benchId: bench, taskId: chat.id }),
    ).rejects.toThrow(TaskNotClaimableError);

    services.capableBenches.allowChat(bench);
    expect(
      (await services.benchQueue.offers({ benchId: bench })).offers,
    ).toMatchObject([{ taskId: chat.id }]);
  });

  it('frees the slot of a chat reported resumable, and claims it again with its session after a message', async () => {
    const { task, claimId } = await services.chatClaimed();
    const research = await services.claimed();
    const next = await services.asked({ question: 'Two' });
    await expect(
      services.benchQueue.claim({ benchId: bench, taskId: next.id }),
    ).rejects.toThrow(TaskNotClaimableError);

    await services.benchQueue.update({
      benchId: bench,
      taskId: task.id,
      claimId,
      state: 'resumable',
      sessionId: 'session-9',
    });
    await services.benchQueue.claim({ benchId: bench, taskId: next.id });
    await services.said(task.id, 'Back again');
    await services.benchQueue.finish({
      benchId: bench,
      taskId: research.task.id,
      claimId: research.claimId,
      outcome: 'done',
    });

    const resumed = await services.benchQueue.claim({
      benchId: bench,
      taskId: task.id,
    });
    expect(resumed.payload).toMatchObject({
      kind: 'chat',
      resumeSessionId: 'session-9',
    });
  });
});

describe('LeasedBenchTaskQueue chats reported resumable', () => {
  it('queues a chat again at once when an owner message is still waiting', async () => {
    const { task, claimId } = await services.chatClaimed();
    await services.said(task.id, 'One more thing');

    await services.benchQueue.update({
      benchId: bench,
      taskId: task.id,
      claimId,
      state: 'resumable',
      sessionId: 'session-9',
    });

    expect(await services.stored(task.id)).toMatchObject({
      state: 'queued',
      sessionId: 'session-9',
    });
  });

  it('keeps a research task running when it reports resumable', async () => {
    const { task, claimId } = await services.claimed();

    await services.benchQueue.update({
      benchId: bench,
      taskId: task.id,
      claimId,
      state: 'resumable',
    });

    expect(await services.stored(task.id)).toMatchObject({ state: 'running' });
  });
});
