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
          now: TaskFixtures.after(1),
        })
      ).message;
      const second = (
        await world().chatMessages.recordOwnerMessage({
          taskId: chat.id,
          text: 'Two',
          imageIds: ['image-1'],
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

      expect([wrongTask, acknowledged, again]).toEqual([0, 1, 0]);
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
        now: TaskFixtures.after(1),
      });

      await world().removeUser(taskIds.ada);

      expect(await world().chatMessages.pending(chat.id)).toEqual([]);
    });
  }
}
