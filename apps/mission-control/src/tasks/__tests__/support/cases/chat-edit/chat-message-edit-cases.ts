import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Editing a message a person sent while it still waits for the chat's bench. */
export class ChatMessageEditCases {
  static define(world: () => TaskWorld): void {
    ChatMessageEditCases.changesMessageAndLine(world);
    ChatMessageEditCases.marksSendNow(world);
    ChatMessageEditCases.refusesTakenAndUnknownLines(world);
    ChatMessageEditCases.neverServesOldTextAfterAnEdit(world);
  }

  private static async said(world: TaskWorld, sendNow = false) {
    const { id: taskId } = await TaskQueueing.queue(world, { kind: 'chat' });
    const { message } = await world.chatMessages.recordMessage({
      workspaceId: foundingWorkspaceId,
      taskId,
      authorUserId: taskIds.ada,
      text: 'Old',
      imageIds: ['image-1'],
      sendNow,
      now: TaskFixtures.after(1),
    });
    return { taskId, message };
  }

  private static async textsOf(world: TaskWorld, taskId: string) {
    const lines = await world.transcript.page({
      workspaceId: foundingWorkspaceId,
      taskId,
      afterSeq: 0,
      limit: 10,
    });
    const messages = await world.chatMessages.pending({
      workspaceId: foundingWorkspaceId,
      taskId,
    });
    return {
      lines: lines.map((line) => line.text),
      messages: messages.map((message) => message.text),
    };
  }

  private static changesMessageAndLine(world: () => TaskWorld): void {
    it('changes the waiting message and its line, and serves the new text', async () => {
      const { taskId, message } = await ChatMessageEditCases.said(world());

      const entry = await world().chatMessages.editWaiting({
        workspaceId: foundingWorkspaceId,
        taskId,
        authorUserId: taskIds.ada,
        seq: message.seq,
        text: 'New',
        sendNow: false,
      });

      expect(entry).toMatchObject({
        author: { userId: taskIds.ada },
        seq: message.seq,
        role: 'owner',
        text: 'New',
        imageIds: ['image-1'],
        sendNow: false,
        servedAt: null,
        ackedAt: null,
      });
      expect(await ChatMessageEditCases.textsOf(world(), taskId)).toEqual({
        lines: ['New'],
        messages: ['New'],
      });
      expect(
        await world().chatMessages.serve({
          workspaceId: foundingWorkspaceId,
          taskId,
          take: 'all',
          now: TaskFixtures.after(2),
        }),
      ).toMatchObject([{ id: message.id, text: 'New' }]);
    });
  }

  private static marksSendNow(world: () => TaskWorld): void {
    it('marks the message to be read at once with sendNow, and never clears the mark', async () => {
      const { taskId, message } = await ChatMessageEditCases.said(world());
      const edit = (sendNow: boolean) =>
        world().chatMessages.editWaiting({
          workspaceId: foundingWorkspaceId,
          taskId,
          authorUserId: taskIds.ada,
          seq: message.seq,
          text: 'New',
          sendNow,
        });

      expect(await edit(true)).toMatchObject({ sendNow: true });
      expect(await edit(false)).toMatchObject({ sendNow: true });
      expect(
        await world().chatMessages.serve({
          workspaceId: foundingWorkspaceId,
          taskId,
          take: 'urgent',
          now: TaskFixtures.after(2),
        }),
      ).toMatchObject([{ id: message.id, text: 'New', sendNow: true }]);
    });
  }

  private static refusesTakenAndUnknownLines(world: () => TaskWorld): void {
    it('changes nothing for a fetched or acknowledged message, another’s, an agent line or no line', async () => {
      const fetched = await ChatMessageEditCases.said(world());
      await world().chatMessages.serve({
        workspaceId: foundingWorkspaceId,
        taskId: fetched.taskId,
        take: 'all',
        now: TaskFixtures.after(2),
      });
      const acknowledged = await ChatMessageEditCases.said(world());
      await world().chatMessages.acknowledge({
        workspaceId: foundingWorkspaceId,
        taskId: acknowledged.taskId,
        ids: [acknowledged.message.id],
        now: TaskFixtures.after(2),
      });
      const waiting = await ChatMessageEditCases.said(world());
      await world().transcript.store({
        workspaceId: foundingWorkspaceId,
        taskId: waiting.taskId,
        claimId: randomUUID(),
        entries: [{ seq: 1, role: 'agent', text: 'Hi' }],
        now: TaskFixtures.after(2),
      });

      const refused = await Promise.all(
        [
          { taskId: waiting.taskId, seq: 1, authorUserId: taskIds.grace },
          { taskId: fetched.taskId, seq: 1 },
          { taskId: acknowledged.taskId, seq: 1 },
          { taskId: waiting.taskId, seq: 2 },
          { taskId: waiting.taskId, seq: 9 },
          { taskId: randomUUID(), seq: 1 },
        ].map((target) =>
          world().chatMessages.editWaiting({
            workspaceId: foundingWorkspaceId,
            authorUserId: taskIds.ada,
            ...target,
            text: 'New',
            sendNow: true,
          }),
        ),
      );

      expect(refused).toEqual([null, null, null, null, null, null]);
      expect(
        await ChatMessageEditCases.textsOf(world(), waiting.taskId),
      ).toEqual({ lines: ['Old', 'Hi'], messages: ['Old'] });
      expect(
        await ChatMessageEditCases.textsOf(world(), fetched.taskId),
      ).toEqual({ lines: ['Old'], messages: ['Old'] });
    });
  }

  private static neverServesOldTextAfterAnEdit(world: () => TaskWorld): void {
    it('serves the text the transcript ends with when a fetch and an edit race', async () => {
      for (let round = 0; round < 10; round += 1) {
        const { taskId, message } = await ChatMessageEditCases.said(world());
        const edit = () =>
          world().chatMessages.editWaiting({
            workspaceId: foundingWorkspaceId,
            taskId,
            authorUserId: taskIds.ada,
            seq: message.seq,
            text: 'New',
            sendNow: false,
          });
        const serve = () =>
          world().chatMessages.serve({
            workspaceId: foundingWorkspaceId,
            taskId,
            take: 'all',
            now: TaskFixtures.after(2),
          });

        const [first, edited] = await Promise.all([serve(), edit()]);
        const later = await serve();

        const kept = edited === null ? 'Old' : 'New';
        expect(
          [...first, ...later].map((served) => served.text),
          `round ${round}: served texts, wanted only the stored one`,
        ).toEqual([...first, ...later].map(() => kept));
        expect(later).toHaveLength(1);
      }
    });
  }
}
