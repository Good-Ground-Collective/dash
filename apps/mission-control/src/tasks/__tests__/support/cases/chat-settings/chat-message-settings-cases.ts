import { expect, it } from 'vitest';

import {
  founding,
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { ChatMessageSettings } from '#src/tasks/definitions/task-chat-settings/task-chat-settings.ts';

interface NamedFieldsCase {
  sent: string;
  settings: ChatMessageSettings | undefined;
  kept: ChatMessageSettings | null;
  chosen: ChatMessageSettings;
  changed: boolean;
}

/** What a second message leaves of a chat that chose `opus` and `high` with its first. */
const namedFieldCases: NamedFieldsCase[] = [
  {
    sent: 'no settings',
    settings: undefined,
    kept: null,
    chosen: { model: 'opus', effort: 'high' },
    changed: false,
  },
  {
    sent: 'empty settings',
    settings: {},
    kept: {},
    chosen: { model: 'opus', effort: 'high' },
    changed: false,
  },
  {
    sent: 'a null model',
    settings: { model: null },
    kept: { model: null },
    chosen: { model: null, effort: 'high' },
    changed: true,
  },
  {
    sent: 'an effort alone',
    settings: { effort: 'low' },
    kept: { effort: 'low' },
    chosen: { model: 'opus', effort: 'low' },
    changed: true,
  },
  {
    sent: 'the choice the chat already has',
    settings: { model: 'opus' },
    kept: { model: 'opus' },
    chosen: { model: 'opus', effort: 'high' },
    changed: false,
  },
];

/** The model and effort a chat message carries, and what they leave on the chat's task. */
export class ChatMessageSettingsCases {
  static define(world: () => TaskWorld): void {
    ChatMessageSettingsCases.storesMessageAndTask(world);
    ChatMessageSettingsCases.changesNamedFieldsOnly(world);
    ChatMessageSettingsCases.servesAgain(world);
    ChatMessageSettingsCases.appliesInOrder(world);
    ChatMessageSettingsCases.overtakesWaitingMessages(world);
    ChatMessageSettingsCases.overtakesFetchedMessages(world);
    ChatMessageSettingsCases.keepsSettingsServedInOrder(world);
    ChatMessageSettingsCases.keepsSettingsThroughAnEdit(world);
  }

  private static async chat(world: TaskWorld): Promise<string> {
    return (await TaskQueueing.queue(world, { kind: 'chat' })).id;
  }

  private static said(
    world: TaskWorld,
    props: {
      taskId: string;
      settings?: ChatMessageSettings;
      sendNow?: boolean;
    },
  ) {
    return world.chatMessages.recordMessage({
      ...founding,
      authorUserId: taskIds.ada,
      text: 'Hello',
      imageIds: [],
      sendNow: false,
      now: TaskFixtures.after(1),
      ...props,
    });
  }

  private static async chosenFor(world: TaskWorld, taskId: string) {
    const task = await world.tasks.find({ ...founding, taskId });
    return { model: task?.model, effort: task?.effort };
  }

  private static async served(
    world: TaskWorld,
    taskId: string,
    take: 'urgent' | 'all' = 'all',
  ) {
    const messages = await world.chatMessages.serve({
      ...founding,
      taskId,
      take,
      now: TaskFixtures.after(2),
    });
    return messages.map((message) => message.settings);
  }

  private static storesMessageAndTask(world: () => TaskWorld): void {
    it('stores the settings on the message and on the task, and says the chat changed', async () => {
      const taskId = await ChatMessageSettingsCases.chat(world());
      const settings = { model: 'opus', effort: 'high' } as const;

      const recorded = await ChatMessageSettingsCases.said(world(), {
        taskId,
        settings,
      });

      expect(recorded.chatChanged).toBe(true);
      expect(recorded.message.settings).toEqual(settings);
      expect(await ChatMessageSettingsCases.chosenFor(world(), taskId)).toEqual(
        settings,
      );
    });
  }

  private static changesNamedFieldsOnly(world: () => TaskWorld): void {
    it.each(namedFieldCases)(
      'changes only what $sent names',
      async ({ settings, kept, chosen, changed }) => {
        const taskId = await ChatMessageSettingsCases.chat(world());
        await ChatMessageSettingsCases.said(world(), {
          taskId,
          settings: { model: 'opus', effort: 'high' },
        });

        const recorded = await ChatMessageSettingsCases.said(world(), {
          taskId,
          ...(settings && { settings }),
        });

        expect(recorded.chatChanged).toBe(changed);
        expect(recorded.message.settings).toStrictEqual(kept);
        expect(
          await ChatMessageSettingsCases.chosenFor(world(), taskId),
        ).toEqual(chosen);
      },
    );
  }

  private static servesAgain(world: () => TaskWorld): void {
    it('serves a message with its settings again until it is acknowledged', async () => {
      const taskId = await ChatMessageSettingsCases.chat(world());
      await ChatMessageSettingsCases.said(world(), {
        taskId,
        settings: { model: 'opus' },
        sendNow: true,
      });

      const first = await ChatMessageSettingsCases.served(
        world(),
        taskId,
        'urgent',
      );
      const again = await ChatMessageSettingsCases.served(world(), taskId);

      expect(first).toEqual([{ model: 'opus' }]);
      expect(again).toEqual([{ model: 'opus' }]);
    });
  }

  private static appliesInOrder(world: () => TaskWorld): void {
    it('serves several waiting messages in order, and leaves the last choice on the task', async () => {
      const taskId = await ChatMessageSettingsCases.chat(world());
      await ChatMessageSettingsCases.said(world(), {
        taskId,
        settings: { model: 'opus', effort: 'low' },
      });
      await ChatMessageSettingsCases.said(world(), { taskId });
      await ChatMessageSettingsCases.said(world(), {
        taskId,
        settings: { model: 'sonnet' },
      });

      expect(await ChatMessageSettingsCases.served(world(), taskId)).toEqual([
        { model: 'opus', effort: 'low' },
        null,
        { model: 'sonnet' },
      ]);
      expect(await ChatMessageSettingsCases.chosenFor(world(), taskId)).toEqual(
        { model: 'sonnet', effort: 'low' },
      );
    });
  }

  private static overtakesWaitingMessages(world: () => TaskWorld): void {
    it('takes the fields an urgent message names out of the earlier messages no bench has fetched', async () => {
      const taskId = await ChatMessageSettingsCases.chat(world());
      await ChatMessageSettingsCases.said(world(), {
        taskId,
        settings: { model: 'opus', effort: 'low' },
      });
      await ChatMessageSettingsCases.said(world(), {
        taskId,
        settings: { model: 'haiku' },
      });
      await ChatMessageSettingsCases.said(world(), {
        taskId,
        settings: { model: null },
        sendNow: true,
      });

      const urgent = await ChatMessageSettingsCases.served(
        world(),
        taskId,
        'urgent',
      );
      const all = await ChatMessageSettingsCases.served(world(), taskId);

      expect(urgent).toEqual([{ model: null }]);
      expect(all).toEqual([{ effort: 'low' }, null, { model: null }]);
    });
  }

  private static overtakesFetchedMessages(world: () => TaskWorld): void {
    it('takes the named fields out of a fetched message that is delivered again after a later urgent one was acknowledged', async () => {
      const taskId = await ChatMessageSettingsCases.chat(world());
      await ChatMessageSettingsCases.said(world(), {
        taskId,
        settings: { model: 'opus' },
      });
      await ChatMessageSettingsCases.served(world(), taskId);
      const { message } = await ChatMessageSettingsCases.said(world(), {
        taskId,
        settings: { model: 'sonnet' },
        sendNow: true,
      });

      await ChatMessageSettingsCases.served(world(), taskId, 'urgent');
      await world().chatMessages.acknowledge({
        ...founding,
        taskId,
        ids: [message.id],
        now: TaskFixtures.after(3),
      });

      expect(await ChatMessageSettingsCases.served(world(), taskId)).toEqual([
        null,
      ]);
      expect(await ChatMessageSettingsCases.chosenFor(world(), taskId)).toEqual(
        { model: 'sonnet', effort: null },
      );
    });
  }

  private static keepsSettingsServedInOrder(world: () => TaskWorld): void {
    it('keeps the settings of messages served in order, on every delivery', async () => {
      const taskId = await ChatMessageSettingsCases.chat(world());
      await ChatMessageSettingsCases.said(world(), {
        taskId,
        settings: { model: 'opus' },
      });
      await ChatMessageSettingsCases.served(world(), taskId);
      await ChatMessageSettingsCases.said(world(), {
        taskId,
        settings: { model: 'sonnet' },
        sendNow: true,
      });

      const first = await ChatMessageSettingsCases.served(world(), taskId);
      const again = await ChatMessageSettingsCases.served(world(), taskId);

      expect(first).toEqual([{ model: 'opus' }, { model: 'sonnet' }]);
      expect(again).toEqual(first);
    });
  }

  private static keepsSettingsThroughAnEdit(world: () => TaskWorld): void {
    it('changes neither the message’s settings nor the task’s choice when the message is edited', async () => {
      const taskId = await ChatMessageSettingsCases.chat(world());
      const { message } = await ChatMessageSettingsCases.said(world(), {
        taskId,
        settings: { model: 'opus' },
      });

      await world().chatMessages.editWaiting({
        ...founding,
        taskId,
        authorUserId: taskIds.ada,
        seq: message.seq,
        text: 'New',
        sendNow: false,
      });

      expect(await ChatMessageSettingsCases.served(world(), taskId)).toEqual([
        { model: 'opus' },
      ]);
      expect(await ChatMessageSettingsCases.chosenFor(world(), taskId)).toEqual(
        { model: 'opus', effort: null },
      );
    });
  }
}
