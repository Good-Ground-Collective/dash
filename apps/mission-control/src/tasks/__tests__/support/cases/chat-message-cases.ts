import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

/** The messages the owner sent a chat, which wait for its bench to acknowledge them. */
export class ChatMessageCases {
  static define(world: () => TaskWorld): void {
    ChatMessageCases.keepsMessagesPendingUntilAcknowledged(world);
    ChatMessageCases.recordsLineAndMessageTogether(world);
    ChatMessageCases.deletesMessagesWithTheirTask(world);
    ChatMessageCases.servesByUrgency(world);
    ChatMessageCases.readsSendNowAtFetch(world);
    ChatMessageCases.marksServedOnce(world);
    ChatMessageCases.showsDeliveryOnOwnerLines(world);
  }

  private static async chat(world: TaskWorld) {
    return TaskQueueing.queue(world, { kind: 'chat' });
  }

  private static keepsMessagesPendingUntilAcknowledged(
    world: () => TaskWorld,
  ): void {
    it('tells a message again until it is acknowledged, and acknowledges only its own task’s messages', async () => {
      const chat = await ChatMessageCases.chat(world());
      const other = await ChatMessageCases.chat(world());
      const first = (
        await world().chatMessages.recordOwnerMessage({
          taskId: chat.id,
          text: 'One',
          imageIds: [],
          sendNow: false,
          now: TaskFixtures.after(1),
        })
      ).message;
      const second = (
        await world().chatMessages.recordOwnerMessage({
          taskId: chat.id,
          text: 'Two',
          imageIds: ['image-1'],
          sendNow: false,
          now: TaskFixtures.after(2),
        })
      ).message;

      expect(
        (await world().chatMessages.pending(chat.id)).map(
          (message) => message.id,
        ),
      ).toEqual([first.id, second.id]);
      expect(
        (await world().chatMessages.pending(chat.id)).map(
          (message) => message.id,
        ),
      ).toEqual([first.id, second.id]);

      const wrongTask = await world().chatMessages.acknowledge({
        taskId: other.id,
        ids: [first.id],
        now: TaskFixtures.after(3),
      });
      const acknowledged = await world().chatMessages.acknowledge({
        taskId: chat.id,
        ids: [first.id],
        now: TaskFixtures.after(3),
      });
      const again = await world().chatMessages.acknowledge({
        taskId: chat.id,
        ids: [first.id],
        now: TaskFixtures.after(4),
      });

      expect(wrongTask).toEqual([]);
      expect(acknowledged).toMatchObject([{ id: first.id, seq: first.seq }]);
      expect(again).toEqual([]);
      expect(
        (await world().chatMessages.pending(chat.id)).map(
          (message) => message.id,
        ),
      ).toEqual([second.id]);
    });
  }

  private static recordsLineAndMessageTogether(world: () => TaskWorld): void {
    it('records an owner message as one transcript line and one pending message with the same seq', async () => {
      const chat = await ChatMessageCases.chat(world());
      await world().transcript.store({
        taskId: chat.id,
        claimId: randomUUID(),
        entries: [{ seq: 1, role: 'agent', text: 'Hi' }],
        now: TaskFixtures.after(1),
      });

      const recorded = await world().chatMessages.recordOwnerMessage({
        taskId: chat.id,
        text: 'Hello',
        imageIds: ['image-1'],
        sendNow: false,
        now: TaskFixtures.after(2),
      });

      const lines = await world().transcript.page({
        taskId: chat.id,
        afterSeq: 0,
        limit: 10,
      });
      const pending = await world().chatMessages.pending(chat.id);
      expect(lines.filter((line) => line.role === 'owner')).toHaveLength(1);
      expect(pending).toHaveLength(1);
      expect(pending[0]?.seq).toBe(lines[1]?.seq);
      expect(recorded.entry.seq).toBe(recorded.message.seq);
      expect(recorded.message).toMatchObject({
        text: 'Hello',
        imageIds: ['image-1'],
      });
    });
  }

  private static deletesMessagesWithTheirTask(world: () => TaskWorld): void {
    it('keeps no message of a chat once its owner is deleted', async () => {
      const chat = await ChatMessageCases.chat(world());
      await world().chatMessages.recordOwnerMessage({
        taskId: chat.id,
        text: 'Hello',
        imageIds: [],
        sendNow: false,
        now: TaskFixtures.after(1),
      });

      await world().removeUser(taskIds.ada);

      expect(await world().chatMessages.pending(chat.id)).toEqual([]);
    });
  }

  private static async said(
    world: TaskWorld,
    props: { taskId: string; text: string; sendNow: boolean },
  ) {
    const recorded = await world.chatMessages.recordOwnerMessage({
      ...props,
      imageIds: [],
      now: TaskFixtures.after(1),
    });
    return recorded.message;
  }

  private static servesByUrgency(world: () => TaskWorld): void {
    it('serves only the messages to be read at once for urgent, and every unacknowledged one for all', async () => {
      const { id: taskId } = await ChatMessageCases.chat(world());
      await ChatMessageCases.said(world(), {
        taskId,
        text: 'Later',
        sendNow: false,
      });
      const now = await ChatMessageCases.said(world(), {
        taskId,
        text: 'Now',
        sendNow: true,
      });
      const serve = async (take: 'urgent' | 'all') =>
        (
          await world().chatMessages.serve({
            taskId,
            take,
            now: TaskFixtures.after(2),
          })
        ).map((message) => message.text);

      expect(await serve('urgent')).toEqual(['Now']);
      expect(
        (await world().chatMessages.pending(taskId)).map(
          (message) => message.servedAt,
        ),
      ).toEqual([null, TaskFixtures.after(2)]);
      expect(await serve('all')).toEqual(['Later', 'Now']);

      await world().chatMessages.acknowledge({
        taskId,
        ids: [now.id],
        now: TaskFixtures.after(3),
      });
      expect(await serve('urgent')).toEqual([]);
      expect(await serve('all')).toEqual(['Later']);
    });
  }

  private static readsSendNowAtFetch(world: () => TaskWorld): void {
    it('serves a waiting message on the next urgent fetch once its sendNow is set', async () => {
      const { id: taskId } = await ChatMessageCases.chat(world());
      const message = await ChatMessageCases.said(world(), {
        taskId,
        text: 'Later',
        sendNow: false,
      });
      const serveUrgent = (minutes: number) =>
        world().chatMessages.serve({
          taskId,
          take: 'urgent',
          now: TaskFixtures.after(minutes),
        });

      const before = await serveUrgent(2);
      await world().chatMessages.editWaiting({
        taskId,
        seq: message.seq,
        text: 'Later',
        sendNow: true,
      });
      const after = await serveUrgent(3);

      expect(before).toEqual([]);
      expect(after).toMatchObject([
        { id: message.id, sendNow: true, servedAt: TaskFixtures.after(3) },
      ]);
    });
  }

  private static marksServedOnce(world: () => TaskWorld): void {
    it('keeps the first servedAt when an unacknowledged message is served again', async () => {
      const { id: taskId } = await ChatMessageCases.chat(world());
      await ChatMessageCases.said(world(), {
        taskId,
        text: 'One',
        sendNow: false,
      });
      const serve = (minutes: number) =>
        world().chatMessages.serve({
          taskId,
          take: 'all',
          now: TaskFixtures.after(minutes),
        });

      const first = await serve(2);
      const again = await serve(3);

      expect(first).toMatchObject([{ servedAt: TaskFixtures.after(2) }]);
      expect(again).toEqual(first);
    });
  }

  private static showsDeliveryOnOwnerLines(world: () => TaskWorld): void {
    it('shows each owner line its message’s delivery, and none on other lines', async () => {
      const { id: taskId } = await ChatMessageCases.chat(world());
      const message = await ChatMessageCases.said(world(), {
        taskId,
        text: 'Hello',
        sendNow: true,
      });
      await world().transcript.store({
        taskId,
        claimId: randomUUID(),
        entries: [{ seq: 1, role: 'agent', text: 'Hi' }],
        now: TaskFixtures.after(2),
      });
      await world().chatMessages.serve({
        taskId,
        take: 'all',
        now: TaskFixtures.after(3),
      });
      await world().chatMessages.acknowledge({
        taskId,
        ids: [message.id],
        now: TaskFixtures.after(4),
      });

      expect(
        await world().transcript.page({ taskId, afterSeq: 0, limit: 10 }),
      ).toMatchObject([
        {
          sendNow: true,
          servedAt: TaskFixtures.after(3),
          ackedAt: TaskFixtures.after(4),
        },
        { sendNow: null, servedAt: null, ackedAt: null },
      ]);
    });
  }
}
