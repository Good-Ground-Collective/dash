import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskLeaseLostError, TaskNotChatError } from '#src/tasks/errors.ts';

let services: TaskServicesWorld;
beforeEach(() => {
  services = new TaskServicesWorld();
  services.startClock();
});
afterEach(() => {
  vi.useRealTimers();
});

const benchId = taskIds.deskBench;

describe('FencedBenchTaskChat messages', () => {
  it('tells the pending messages in order until they are acknowledged', async () => {
    const { task, claimId } = await services.chatClaimed();
    await services.said(task.id, 'One');
    await services.said(task.id, 'Two');
    const claim = { benchId, taskId: task.id, claimId, take: 'all' as const };

    const first = await services.benchChat.pending(claim);
    const again = await services.benchChat.pending(claim);
    expect(first.messages.map((message) => message.text)).toEqual([
      'One',
      'Two',
    ]);
    expect(again.messages).toHaveLength(2);

    const [one] = first.messages;
    await services.benchChat.acknowledge({
      ...claim,
      messageIds: [one?.id ?? ''],
    });
    expect(
      (await services.benchChat.pending(claim)).messages.map(
        (message) => message.text,
      ),
    ).toEqual(['Two']);
  });

  it('tells an interrupt once', async () => {
    const { task, claimId } = await services.chatClaimed();
    const claim = { benchId, taskId: task.id, claimId, take: 'all' as const };
    await services.chats.interrupt({
      ownerUserId: taskIds.ada,
      taskId: task.id,
    });

    expect((await services.benchChat.pending(claim)).interrupt).toBe(true);
    expect((await services.benchChat.pending(claim)).interrupt).toBe(false);
  });

  it('refuses a claim that is not the bench’s, and a task that is not a chat', async () => {
    const { task } = await services.chatClaimed();
    const research = await services.claimed();

    await expect(
      services.benchChat.pending({
        benchId,
        taskId: task.id,
        claimId: crypto.randomUUID(),
        take: 'all',
      }),
    ).rejects.toThrow(TaskLeaseLostError);
    await expect(
      services.benchChat.pending({
        benchId,
        taskId: research.task.id,
        claimId: research.claimId,
        take: 'all',
      }),
    ).rejects.toThrow(TaskNotChatError);
  });
});

describe('FencedBenchTaskChat transcript', () => {
  it('stores each line once and tells the owner only of new ones', async () => {
    const { task, claimId } = await services.chatClaimed();
    const claim = { benchId, taskId: task.id, claimId };
    const entries = [
      { seq: 1, role: 'agent' as const, text: 'Looking.' },
      { seq: 2, role: 'tool' as const, text: '{}', toolName: 'Read' },
    ];

    await services.benchChat.storeEntries({ ...claim, entries });
    await services.benchChat.storeEntries({ ...claim, entries });

    expect(
      (
        await services.chats.transcript({
          ownerUserId: taskIds.ada,
          taskId: task.id,
          afterSeq: 0,
          limit: 10,
        })
      ).map((entry) => entry.seq),
    ).toEqual([1, 2]);
    expect(services.chatEvents.transcriptUpdates).toEqual([
      { taskId: task.id, seq: 2 },
    ]);
  });

  it('refuses to store for a claim that lapsed', async () => {
    const { task, claimId } = await services.chatClaimed();
    await services.benchQueue.finish({
      benchId,
      taskId: task.id,
      claimId,
      outcome: 'done',
    });

    await expect(
      services.benchChat.storeEntries({
        benchId,
        taskId: task.id,
        claimId,
        entries: [{ seq: 1, role: 'agent', text: 'Late' }],
      }),
    ).rejects.toThrow(TaskLeaseLostError);
  });
});

describe('FencedBenchTaskChat deltas', () => {
  it('publishes the text, stores nothing and leaves the lease as it was', async () => {
    const { task, claimId } = await services.chatClaimed();
    const before = await services.stored(task.id);
    services.clock.advance(20_000);

    await services.benchChat.publishDelta({
      benchId,
      taskId: task.id,
      claimId,
      text: 'Looking at the',
    });

    expect(services.chatEvents.textDeltas).toEqual([
      { taskId: task.id, text: 'Looking at the' },
    ]);
    expect(await services.stored(task.id)).toEqual(before);
    expect(
      await services.world.transcript.page({
        taskId: task.id,
        afterSeq: 0,
        limit: 10,
      }),
    ).toEqual([]);
  });
});
