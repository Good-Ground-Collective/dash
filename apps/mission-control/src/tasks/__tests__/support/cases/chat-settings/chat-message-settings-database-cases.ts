import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { expect, it } from 'vitest';

import {
  founding,
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TasksDatabase } from '#src/tasks/__tests__/support/tasks-database.ts';
import { taskChatMessageTable } from '#src/tasks/repositories/task-chat-messages/task-chat-messages-table.ts';

/** What only Postgres can show of chat settings: that a failed write leaves nothing, and how a bad stored value reads. */
export class ChatMessageSettingsDatabaseCases {
  static define(database: () => TasksDatabase): void {
    ChatMessageSettingsDatabaseCases.rollsBack(database);
    ChatMessageSettingsDatabaseCases.readsBadValues(database);
    ChatMessageSettingsDatabaseCases.overtakesUsableFieldsOnly(database);
  }

  private static rollsBack(database: () => TasksDatabase): void {
    it('stores neither the message nor the task’s choice when the message cannot be stored', async () => {
      const { id: taskId } = await TaskQueueing.queue(database(), {
        kind: 'chat',
      });

      await expect(
        database().chatMessages.recordMessage({
          ...founding,
          taskId,
          authorUserId: randomUUID(),
          text: 'Hello',
          imageIds: [],
          sendNow: false,
          settings: { model: 'opus' },
          now: TaskFixtures.after(1),
        }),
      ).rejects.toThrow(Error);

      expect(
        await database().tasks.find({ ...founding, taskId }),
      ).toMatchObject({ model: null });
      expect(
        await database().chatMessages.pending({ ...founding, taskId }),
      ).toEqual([]);
    });
  }

  private static readsBadValues(database: () => TasksDatabase): void {
    it.each([
      {
        stored: 'an unusable model',
        value: '{"model":"-x","effort":"low"}',
        read: { effort: 'low' },
      },
      { stored: 'a value that is no object', value: '"opus"', read: null },
    ])('reads $stored without failing the fetch', async ({ value, read }) => {
      const { id: taskId } = await TaskQueueing.queue(database(), {
        kind: 'chat',
      });
      await database().chatMessages.recordMessage({
        ...founding,
        taskId,
        authorUserId: taskIds.ada,
        text: 'Hello',
        imageIds: [],
        sendNow: true,
        now: TaskFixtures.after(1),
      });
      await database()
        .database.system.update(taskChatMessageTable)
        .set({ settings: JSON.parse(value) })
        .where(eq(taskChatMessageTable.taskId, taskId));

      const served = await database().chatMessages.serve({
        ...founding,
        taskId,
        take: 'urgent',
        now: TaskFixtures.after(2),
      });

      expect(served.map((message) => message.settings)).toEqual([read]);
    });
  }

  private static overtakesUsableFieldsOnly(
    database: () => TasksDatabase,
  ): void {
    it('keeps an earlier message’s model when a later urgent message’s stored model is unusable', async () => {
      const { id: taskId } = await TaskQueueing.queue(database(), {
        kind: 'chat',
      });
      const said = {
        ...founding,
        taskId,
        authorUserId: taskIds.ada,
        text: 'Hello',
        imageIds: [],
        now: TaskFixtures.after(1),
      };
      await database().chatMessages.recordMessage({
        ...said,
        sendNow: false,
        settings: { model: 'opus' },
      });
      const { message } = await database().chatMessages.recordMessage({
        ...said,
        sendNow: true,
      });
      await database()
        .database.system.update(taskChatMessageTable)
        .set({ settings: JSON.parse('{"model":"-x"}') })
        .where(eq(taskChatMessageTable.id, message.id));
      const serve = (take: 'urgent' | 'all') =>
        database().chatMessages.serve({
          ...founding,
          taskId,
          take,
          now: TaskFixtures.after(2),
        });

      await serve('urgent');

      expect((await serve('all'))[0]?.settings).toEqual({ model: 'opus' });
    });
  }
}
