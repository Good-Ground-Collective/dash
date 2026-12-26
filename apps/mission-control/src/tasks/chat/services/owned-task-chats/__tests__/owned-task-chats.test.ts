import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import {
  TaskAlreadyEndedError,
  TaskMessageAlreadyTakenError,
  TaskMessageNotFoundError,
  TaskNotChatError,
  TaskNotFoundError,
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

const ada = taskIds.ada;
const asAda = { ownerUserId: ada, workspaceId: foundingWorkspaceId };
const asGrace = { ...asAda, ownerUserId: taskIds.grace };

describe('StoredOwnedTaskChats messages', () => {
  it('adds the owner’s line to the transcript, keeps a message for the bench and tells the owner', async () => {
    const { task } = await services.chatClaimed();

    const imageId = await services.uploaded(task.id);

    const entry = await services.said(task.id, 'And the tests?', [imageId]);

    expect(entry).toMatchObject({
      seq: 1,
      role: 'owner',
      text: 'And the tests?',
      imageIds: [imageId],
    });
    expect(await services.world.chatMessages.pending(task.id)).toMatchObject([
      { seq: 1, text: 'And the tests?', imageIds: [imageId] },
    ]);
    expect(services.chatEvents.transcriptUpdates).toEqual([
      { taskId: task.id, seq: 1 },
    ]);
  });

  it('queues a resumable chat again and tells the listeners', async () => {
    const { task, claimId } = await services.chatClaimed();
    await services.benchQueue.update({
      benchId: taskIds.deskBench,
      taskId: task.id,
      claimId,
      state: 'resumable',
    });
    const announced = services.heard.changes.length;

    await services.said(task.id, 'Back');

    expect(await services.stored(task.id)).toMatchObject({ state: 'queued' });
    expect(services.heard.changes.slice(announced)).toMatchObject([
      { taskId: task.id, state: 'queued' },
    ]);
  });

  it('answers not found for another person’s task and for none, and refuses a research task or an ended chat', async () => {
    const { task, claimId } = await services.chatClaimed();
    const research = await services.asked();

    await expect(
      services.chats.send({
        ...asGrace,
        taskId: task.id,
        text: 'Hi',
        imageIds: [],
        sendNow: false,
      }),
    ).rejects.toThrow(TaskNotFoundError);
    await expect(services.said(research.id, 'Hi')).rejects.toThrow(
      TaskNotChatError,
    );

    await services.benchQueue.finish({
      benchId: taskIds.deskBench,
      taskId: task.id,
      claimId,
      outcome: 'done',
    });
    await expect(services.said(task.id, 'Hi')).rejects.toThrow(
      TaskAlreadyEndedError,
    );
    expect(await services.world.chatMessages.pending(task.id)).toEqual([]);
  });
});

describe('StoredOwnedTaskChats in another workspace', () => {
  it('finds neither the chat to say to nor its transcript', async () => {
    const { task } = await services.chatClaimed();
    const asked = {
      ...asAda,
      workspaceId: taskIds.otherWorkspace,
      taskId: task.id,
    };

    await expect(
      services.chats.send({
        ...asked,
        text: 'Hi',
        imageIds: [],
        sendNow: false,
      }),
    ).rejects.toThrow(TaskNotFoundError);
    await expect(
      services.chats.transcript({ ...asked, afterSeq: 0, limit: 10 }),
    ).rejects.toThrow(TaskNotFoundError);
    await expect(services.chats.view(asked)).rejects.toThrow(TaskNotFoundError);
    expect(await services.world.chatMessages.pending(task.id)).toEqual([]);
  });
});

describe('StoredOwnedTaskChats messages written while the chat changes state', () => {
  it('queues a chat again that became resumable after the owner’s message was read but before it was written', async () => {
    const { task, claimId } = await services.chatClaimed();
    const record = services.world.chatMessages.recordOwnerMessage.bind(
      services.world.chatMessages,
    );
    vi.spyOn(
      services.world.chatMessages,
      'recordOwnerMessage',
    ).mockImplementationOnce(async (props) => {
      await services.benchQueue.update({
        benchId: taskIds.deskBench,
        taskId: task.id,
        claimId,
        state: 'resumable',
      });
      return record(props);
    });
    const announced = services.heard.changes.length;

    await services.said(task.id, 'Back');

    expect(await services.stored(task.id)).toMatchObject({ state: 'queued' });
    expect(services.heard.changes.slice(announced)).toMatchObject([
      { taskId: task.id, state: 'resumable' },
      { taskId: task.id, state: 'queued' },
    ]);
    expect(await services.world.chatMessages.pending(task.id)).toMatchObject([
      { text: 'Back' },
    ]);
  });
});

describe('StoredOwnedTaskChats interrupts', () => {
  it('keeps the request for the bench to take once', async () => {
    const { task, claimId } = await services.chatClaimed();

    const interrupted = await services.chats.interrupt({
      ownerUserId: ada,
      taskId: task.id,
    });

    expect(interrupted.interruptRequestedAt).toEqual(services.clock.now());
    expect(
      await services.benchChat.serve({
        benchId: taskIds.deskBench,
        taskId: task.id,
        claimId,
        take: 'all',
      }),
    ).toMatchObject({ interrupt: true });
  });

  it('has nothing to interrupt in a chat no bench holds, and refuses an ended one', async () => {
    const { task, claimId } = await services.chatClaimed();
    await services.benchQueue.update({
      benchId: taskIds.deskBench,
      taskId: task.id,
      claimId,
      state: 'resumable',
    });

    const idle = await services.chats.interrupt({
      ownerUserId: ada,
      taskId: task.id,
    });

    expect(idle).toMatchObject({
      state: 'resumable',
      interruptRequestedAt: null,
    });
    await services.queue.cancel({ ownerUserId: ada, taskId: task.id });
    await expect(
      services.chats.interrupt({ ownerUserId: ada, taskId: task.id }),
    ).rejects.toThrow(TaskAlreadyEndedError);
  });
});

describe('StoredOwnedTaskChats reads', () => {
  it('pages the transcript for its owner only', async () => {
    const { task } = await services.chatClaimed();
    await services.said(task.id, 'One');
    await services.said(task.id, 'Two');

    const page = await services.chats.transcript({
      ...asAda,
      taskId: task.id,
      afterSeq: 1,
      limit: 10,
    });

    expect(page.map((entry) => entry.text)).toEqual(['Two']);
    await expect(
      services.chats.transcript({
        ...asGrace,
        taskId: task.id,
        afterSeq: 0,
        limit: 10,
      }),
    ).rejects.toThrow(TaskNotFoundError);
  });

  it('shows the open questions its agent asked, by bench and session', async () => {
    const { task, claimId } = await services.chatClaimed();
    await services.benchQueue.update({
      benchId: taskIds.deskBench,
      taskId: task.id,
      claimId,
      state: 'running',
      sessionId: 'session-1',
    });
    const asked = AgentQuestionFixtures.recording({
      principalId: taskIds.deskBench,
      sessionId: 'session-1',
    });
    await services.questions.record(asked);
    await services.questions.record(
      AgentQuestionFixtures.recording({
        principalId: taskIds.spareBench,
        sessionId: 'session-1',
      }),
    );

    const view = await services.chats.view({
      ...asAda,
      taskId: task.id,
    });

    expect(view.openQuestions).toEqual([
      { questionId: asked.id, needsYouItemId: null },
    ]);
  });
});

describe('StoredOwnedTaskChats edits', () => {
  it.each([false, true])(
    'changes a waiting message and tells the owner, with sendNow %s',
    async (sendNow) => {
      const { task, claimId } = await services.chatClaimed();
      await services.said(task.id, 'Old');

      const entry = await services.edited({ taskId: task.id, sendNow });

      expect(entry).toMatchObject({ seq: 1, text: 'New', sendNow });
      expect(services.chatEvents.edits).toEqual([{ taskId: task.id, seq: 1 }]);
      const served = await services.benchChat.serve({
        benchId: taskIds.deskBench,
        taskId: task.id,
        claimId,
        take: sendNow ? 'urgent' : 'all',
      });
      expect(served.messages).toMatchObject([{ text: 'New', sendNow }]);
    },
  );
});

describe('StoredOwnedTaskChats edit refusals', () => {
  it('refuses a fetched message, a line that is not the owner’s and someone else’s chat', async () => {
    const { task, claimId } = await services.chatClaimed();
    const claim = { benchId: taskIds.deskBench, taskId: task.id, claimId };
    await services.said(task.id, 'Old');
    await services.benchChat.storeEntries({
      ...claim,
      entries: [{ seq: 1, role: 'agent', text: 'Hi' }],
    });
    await services.benchChat.serve({ ...claim, take: 'all' });

    await expect(services.edited({ taskId: task.id })).rejects.toThrow(
      TaskMessageAlreadyTakenError,
    );
    await expect(services.edited({ taskId: task.id, seq: 2 })).rejects.toThrow(
      TaskMessageNotFoundError,
    );
    await expect(services.edited({ taskId: task.id, seq: 3 })).rejects.toThrow(
      TaskMessageNotFoundError,
    );
    await expect(
      services.edited({ taskId: task.id, ownerUserId: taskIds.grace }),
    ).rejects.toThrow(TaskNotFoundError);
    expect(services.chatEvents.edits).toEqual([]);
  });

  it('refuses an ended chat and a task that is not a chat', async () => {
    const { task, claimId } = await services.chatClaimed();
    await services.said(task.id, 'Old');
    const research = await services.asked();
    await services.benchQueue.finish({
      benchId: taskIds.deskBench,
      taskId: task.id,
      claimId,
      outcome: 'done',
    });

    await expect(services.edited({ taskId: task.id })).rejects.toThrow(
      TaskAlreadyEndedError,
    );
    await expect(services.edited({ taskId: research.id })).rejects.toThrow(
      TaskNotChatError,
    );
  });
});
