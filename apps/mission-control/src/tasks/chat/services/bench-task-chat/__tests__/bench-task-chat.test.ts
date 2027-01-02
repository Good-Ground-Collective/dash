import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SessionOptionReports } from '#src/tasks/__tests__/support/chat/session-option-reports.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import {
  taskIds,
  founding,
  foundingDesk,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskLeaseLostError, TaskNotChatError } from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let services: TaskServicesWorld;
beforeEach(async () => {
  services = new TaskServicesWorld();
  await services.allowPersonalWork();
  services.startClock();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('FencedBenchTaskChat messages', () => {
  it('tells the pending messages in order until they are acknowledged', async () => {
    const { task, claimId } = await services.chatClaimed();
    await services.said(task.id, 'One');
    await services.said(task.id, 'Two');
    const claim = {
      ...foundingDesk,
      taskId: task.id,
      claimId,
      take: 'all' as const,
    };

    const first = await services.benchChat.serve(claim);
    const again = await services.benchChat.serve(claim);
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
      (await services.benchChat.serve(claim)).messages.map(
        (message) => message.text,
      ),
    ).toEqual(['Two']);
  });

  it('tells an interrupt once', async () => {
    const { task, claimId } = await services.chatClaimed();
    const claim = {
      ...foundingDesk,
      taskId: task.id,
      claimId,
      take: 'all' as const,
    };
    await services.chats.interrupt({
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
    });

    expect((await services.benchChat.serve(claim)).interrupt).toBe(true);
    expect((await services.benchChat.serve(claim)).interrupt).toBe(false);
  });
});

describe('FencedBenchTaskChat refusals', () => {
  it('refuses a claim that is not the bench’s, and a task that is not a chat', async () => {
    const { task } = await services.chatClaimed();
    const research = await services.claimed();

    await expect(
      services.benchChat.serve({
        ...foundingDesk,
        taskId: task.id,
        claimId: crypto.randomUUID(),
        take: 'all',
      }),
    ).rejects.toThrow(TaskLeaseLostError);
    await expect(
      services.benchChat.serve({
        ...foundingDesk,
        taskId: research.task.id,
        claimId: research.claimId,
        take: 'all',
      }),
    ).rejects.toThrow(TaskNotChatError);
  });
});

describe('FencedBenchTaskChat deliveries', () => {
  it('tells the owner which messages were newly delivered, once', async () => {
    const { task, claimId } = await services.chatClaimed();
    await services.said(task.id, 'One');
    await services.said(task.id, 'Two');
    const claim = { ...foundingDesk, taskId: task.id, claimId };
    const { messages } = await services.benchChat.serve({
      ...claim,
      take: 'all',
    });
    const messageIds = messages.map((message) => message.id).toReversed();

    await services.benchChat.acknowledge({
      ...claim,
      messageIds,
    });
    await services.benchChat.acknowledge({
      ...claim,
      messageIds,
    });

    expect(services.chatEvents.deliveries).toEqual([
      { taskId: task.id, seqs: [1, 2] },
    ]);
  });
});

describe('FencedBenchTaskChat mission controls', () => {
  it.each(['urgent', 'all'] as const)(
    'tells a pause once to a %s read, and announces the paused mission',
    async (take) => {
      const { task, claimId } = await services.missionClaimed();
      const claim = { ...foundingDesk, taskId: task.id, claimId, take };
      await services.world.missionRunControls.pause({
        ...founding,
        taskId: task.id,
        now: new Date(),
      });
      const heard = services.heard.changes.length;

      expect((await services.benchChat.serve(claim)).control).toBe('pause');
      expect((await services.benchChat.serve(claim)).control).toBeNull();
      expect(services.heard.changes).toHaveLength(heard + 1);
    },
  );

  it('announces a served resume once and a served stop not at all', async () => {
    const { task, claimId } = await services.missionClaimed();
    const claim = {
      ...foundingDesk,
      taskId: task.id,
      claimId,
      take: 'all' as const,
    };
    const request = { ...founding, taskId: task.id, now: new Date() };
    const controls = services.world.missionRunControls;
    await controls.pause(request);
    await services.benchChat.serve(claim);
    await controls.resume(request);
    const heard = services.heard.changes.length;

    expect((await services.benchChat.serve(claim)).control).toBe('resume');
    expect(services.heard.changes).toHaveLength(heard + 1);

    await controls.requestStop(request);
    expect((await services.benchChat.serve(claim)).control).toBe('stop');
    expect(services.heard.changes).toHaveLength(heard + 1);
  });
});

describe('FencedBenchTaskChat transcript', () => {
  it('stores each line once and tells the owner only of new ones', async () => {
    const { task, claimId } = await services.chatClaimed();
    const claim = { ...foundingDesk, taskId: task.id, claimId };
    const entries = [
      { seq: 1, role: 'agent' as const, text: 'Looking.' },
      { seq: 2, role: 'tool' as const, text: '{}', toolName: 'Read' },
    ];

    await services.benchChat.storeEntries({
      ...claim,
      entries,
    });
    await services.benchChat.storeEntries({
      ...claim,
      entries,
    });

    expect(
      (
        await services.chats.transcript({
          userId: taskIds.ada,
          workspaceId: foundingWorkspaceId,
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
      ...foundingDesk,
      taskId: task.id,
      claimId,
      outcome: 'done',
    });

    await expect(
      services.benchChat.storeEntries({
        ...foundingDesk,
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
      ...foundingDesk,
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
        ...founding,
        taskId: task.id,
        afterSeq: 0,
        limit: 10,
      }),
    ).toEqual([]);
  });
});

describe('FencedBenchTaskChat session options', () => {
  it('keeps the report once the chat has paused, and takes no other', async () => {
    const { task, claimId } = await services.chatClaimed();
    const claim = { ...foundingDesk, taskId: task.id, claimId };
    const options = { models: [], commands: [], currentModel: 'opus' };
    await services.benchChat.reportSessionOptions({ ...claim, options });
    await services.benchQueue.update({
      ...claim,
      state: 'resumable',
      sessionId: 'session',
    });

    await expect(
      services.benchChat.reportSessionOptions({
        ...claim,
        options: { ...options, currentModel: null },
      }),
    ).rejects.toThrow(TaskLeaseLostError);
    await expect(
      SessionOptionReports.offered(services.world.sessionOptions, {
        ...founding,
        taskId: task.id,
      }),
    ).resolves.toMatchObject(options);
    expect(services.chatEvents.sessionOptionUpdates).toEqual([
      { taskId: task.id },
    ]);
  });

  it('publishes nothing when the claim is lost between the check and the write', async () => {
    const { task, claimId } = await services.chatClaimed();
    const claim = { ...foundingDesk, taskId: task.id, claimId };
    const options = { models: [], commands: [], currentModel: 'opus' };
    const held = structuredClone(await services.world.tasks.held(foundingDesk));
    await services.benchQueue.update({
      ...claim,
      state: 'resumable',
      sessionId: 'session',
    });
    vi.spyOn(services.world.tasks, 'held').mockResolvedValueOnce(held);

    await expect(
      services.benchChat.reportSessionOptions({ ...claim, options }),
    ).rejects.toThrow(TaskLeaseLostError);
    await expect(
      SessionOptionReports.offered(services.world.sessionOptions, {
        ...founding,
        taskId: task.id,
      }),
    ).resolves.toEqual(SessionOptionReports.NOTHING);
    expect(services.chatEvents.sessionOptionUpdates).toEqual([]);
  });
});
