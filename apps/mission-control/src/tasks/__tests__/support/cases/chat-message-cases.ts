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
      const first = await world().chatMessages.insert({
        taskId: chat.id,
        seq: 1,
        text: 'One',
        imageIds: [],
        now: TaskFixtures.after(1),
      });
      const second = await world().chatMessages.insert({
        taskId: chat.id,
        seq: 2,
        text: 'Two',
        imageIds: ['image-1'],
        now: TaskFixtures.after(2),
      });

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

  private static deletesMessagesWithTheirTask(world: () => TaskWorld): void {
    it('keeps no message of a chat once its owner is deleted', async () => {
      const chat = await ChatMessageCases.chat(world());
      await world().chatMessages.insert({
        taskId: chat.id,
        seq: 1,
        text: 'Hello',
        imageIds: [],
        now: TaskFixtures.after(1),
      });

      await world().removeUser(taskIds.ada);

      expect(await world().chatMessages.pending(chat.id)).toEqual([]);
    });
  }
}
