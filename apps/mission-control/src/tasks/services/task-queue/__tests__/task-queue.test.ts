import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BenchNotFoundError } from '#src/benches/errors.ts';
import { ObjectiveNotFoundError } from '#src/objectives/errors.ts';
import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import {
  TaskAlreadyEndedError,
  TaskBenchCannotChatError,
  TaskNoBenchError,
  TaskNotFoundError,
  TaskNotRetryableError,
  ThreadNotFoundError,
} from '#src/tasks/errors.ts';

let services: TaskServicesWorld;
beforeEach(() => {
  services = new TaskServicesWorld();
  services.startClock();
});
afterEach(() => {
  vi.useRealTimers();
});

const ada = taskIds.ada;
const question = 'Which queue suits a long run?';

describe('OwnedTaskQueue bench ownership', () => {
  it('answers "bench not found" for a bench the person does not own, on every call that names one', async () => {
    const { thread } = await services.queue.create({
      ownerUserId: ada,
      question,
      benchId: taskIds.deskBench,
    });
    const failed = await services.ended({ outcome: 'failed' });
    const foreign = taskIds.graceBench;

    await expect(
      services.queue.create({ ownerUserId: ada, question, benchId: foreign }),
    ).rejects.toThrow(BenchNotFoundError);
    await expect(
      services.queue.followUp({
        ownerUserId: ada,
        threadId: thread.id,
        question,
        benchId: foreign,
      }),
    ).rejects.toThrow(BenchNotFoundError);
    await expect(
      services.queue.retry({
        ownerUserId: ada,
        taskId: failed.id,
        benchId: foreign,
      }),
    ).rejects.toThrow(BenchNotFoundError);
    await expect(
      services.queue.setDefaultBench({ ownerUserId: ada, benchId: foreign }),
    ).rejects.toThrow(BenchNotFoundError);
    await expect(
      services.queue.create({
        ownerUserId: ada,
        question,
        benchId: '00000000-0000-4000-8000-0000000000aa',
      }),
    ).rejects.toThrow(BenchNotFoundError);
  });
});

describe('OwnedTaskQueue another person’s records', () => {
  it('answers "not found" for another person’s thread and task', async () => {
    const task = await services.asked();
    const grace = { ownerUserId: taskIds.grace, benchId: taskIds.graceBench };

    await expect(
      services.queue.followUp({ ...grace, threadId: task.threadId, question }),
    ).rejects.toThrow(ThreadNotFoundError);
    await expect(
      services.queue.markAnswered({
        ownerUserId: grace.ownerUserId,
        threadId: task.threadId,
      }),
    ).rejects.toThrow(ThreadNotFoundError);
    await expect(
      services.queue.cancel({
        ownerUserId: grace.ownerUserId,
        taskId: task.id,
      }),
    ).rejects.toThrow(TaskNotFoundError);
    await expect(
      services.queue.retry({ ...grace, taskId: task.id }),
    ).rejects.toThrow(TaskNotFoundError);
  });
});

describe('OwnedTaskQueue default bench', () => {
  it('queues to the default bench, and fails with no bench when none is set', async () => {
    await expect(
      services.queue.create({ ownerUserId: ada, question }),
    ).rejects.toThrow(TaskNoBenchError);
    expect(await services.queue.defaultBench({ ownerUserId: ada })).toBeNull();

    await services.queue.setDefaultBench({
      ownerUserId: ada,
      benchId: taskIds.spareBench,
    });
    const { task } = await services.queue.create({
      ownerUserId: ada,
      question,
    });

    expect(task).toMatchObject({
      benchId: taskIds.spareBench,
      origin: 'new',
      state: 'queued',
      question,
    });
    expect(await services.queue.defaultBench({ ownerUserId: ada })).toBe(
      taskIds.spareBench,
    );
  });
});

describe('OwnedTaskQueue follow-ups', () => {
  it('follows up the latest done task and reopens an answered thread', async () => {
    const done = await services.ended({ outcome: 'done' });
    await services.queue.markAnswered({
      ownerUserId: ada,
      threadId: done.threadId,
    });

    const followUp = await services.queue.followUp({
      ownerUserId: ada,
      threadId: done.threadId,
      question: 'And for short ones?',
      benchId: taskIds.deskBench,
    });

    expect(followUp).toMatchObject({
      origin: 'follow_up',
      parentTaskId: done.id,
      question: 'And for short ones?',
    });
    expect(await services.world.threads.find(ada, done.threadId)).toMatchObject(
      { status: 'open', answeredAt: null },
    );
  });
});

describe('OwnedTaskQueue retries', () => {
  it('retries only a failed or cancelled task, with its question and parent', async () => {
    const failed = await services.ended({ outcome: 'failed' });
    const queued = await services.asked();

    await expect(
      services.queue.retry({ ownerUserId: ada, taskId: queued.id }),
    ).rejects.toThrow(TaskNotRetryableError);
    const retried = await services.queue.retry({
      ownerUserId: ada,
      taskId: failed.id,
    });

    expect(retried).toMatchObject({
      origin: 'retry',
      state: 'queued',
      question: failed.question,
      threadId: failed.threadId,
      parentTaskId: failed.parentTaskId,
      benchId: taskIds.deskBench,
    });
  });

  it('retries a cancelled task', async () => {
    const queued = await services.asked();
    await services.queue.cancel({ ownerUserId: ada, taskId: queued.id });

    const retried = await services.queue.retry({
      ownerUserId: ada,
      taskId: queued.id,
    });

    expect(retried.origin).toBe('retry');
  });
});

describe('OwnedTaskQueue cancelling', () => {
  it('cancels a queued task at once', async () => {
    const queued = await services.asked();

    const cancelled = await services.queue.cancel({
      ownerUserId: ada,
      taskId: queued.id,
    });

    expect(cancelled.state).toBe('cancelled');
    await expect(
      services.queue.cancel({ ownerUserId: ada, taskId: queued.id }),
    ).rejects.toThrow(TaskAlreadyEndedError);
  });

  it('asks a running task to stop, and its next renewal says so', async () => {
    const { task, claimId } = await services.claimed();
    const renewal = { benchId: taskIds.deskBench, taskId: task.id, claimId };
    expect(await services.benchQueue.renew(renewal)).toMatchObject({
      cancelRequested: false,
    });

    const requested = await services.queue.cancel({
      ownerUserId: ada,
      taskId: task.id,
    });

    expect(requested).toMatchObject({
      state: 'running',
      cancelRequestedAt: services.clock.now(),
    });
    expect(await services.benchQueue.renew(renewal)).toMatchObject({
      cancelRequested: true,
    });
  });
});

describe('OwnedTaskQueue announcements', () => {
  it('tells the listeners once of each change and once of each ending', async () => {
    const { task, thread } = await services.queue.create({
      ownerUserId: ada,
      question,
      benchId: taskIds.deskBench,
    });

    await services.queue.cancel({ ownerUserId: ada, taskId: task.id });
    await services.queue.markAnswered({
      ownerUserId: ada,
      threadId: thread.id,
    });

    expect(services.heard.changes).toEqual([
      { taskId: task.id, state: 'queued', threadStatus: 'open' },
      { taskId: task.id, state: 'cancelled', threadStatus: 'open' },
      { taskId: task.id, state: 'cancelled', threadStatus: 'answered' },
    ]);
    expect(services.heard.endings).toEqual([
      { taskId: task.id, state: 'cancelled' },
    ]);
  });
});

describe('OwnedTaskQueue linked research', () => {
  it('hands the objective’s links and repository to the bench that claims the task, and keeps them on a follow-up', async () => {
    const { task, thread } = await services.queue.create({
      ownerUserId: ada,
      question,
      benchId: taskIds.deskBench,
      objectiveId: taskObjectives.githubEpic,
    });

    const { payload } = await services.benchQueue.claim({
      benchId: taskIds.deskBench,
      taskId: task.id,
    });
    const followUp = await services.queue.followUp({
      ownerUserId: ada,
      threadId: thread.id,
      question,
      benchId: taskIds.deskBench,
    });

    expect(payload).toMatchObject({
      links: { epic: 'https://github.com/acme/app/issues/12' },
      repository: 'acme/app',
    });
    expect(followUp).toMatchObject({
      links: { epic: 'https://github.com/acme/app/issues/12' },
      repository: 'acme/app',
    });
  });

  it('answers "objective not found" for one the person cannot see, and stores nothing', async () => {
    await expect(
      services.queue.create({
        ownerUserId: taskIds.grace,
        question,
        benchId: taskIds.graceBench,
        objectiveId: taskObjectives.githubEpic,
      }),
    ).rejects.toThrow(ObjectiveNotFoundError);
    expect(services.heard.changes).toEqual([]);
  });
});

describe('OwnedTaskQueue chats', () => {
  it('starts a chat on a bench that reports chat, with the first message as its question', async () => {
    const task = await services.chatAsked({ question: 'Can you look?' });

    expect(task).toMatchObject({
      kind: 'chat',
      state: 'queued',
      question: 'Can you look?',
    });
  });

  it('refuses a chat on a bench that does not report chat', async () => {
    await expect(
      services.queue.create({
        ownerUserId: ada,
        kind: 'chat',
        question,
        benchId: taskIds.deskBench,
      }),
    ).rejects.toThrow(TaskBenchCannotChatError);
  });

  it('cancels a resumable chat at once', async () => {
    const { task, claimId } = await services.chatClaimed();
    await services.benchQueue.update({
      benchId: taskIds.deskBench,
      taskId: task.id,
      claimId,
      state: 'resumable',
    });

    const cancelled = await services.queue.cancel({
      ownerUserId: ada,
      taskId: task.id,
    });

    expect(cancelled.state).toBe('cancelled');
  });
});
