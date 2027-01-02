import { describe, expect, it } from 'vitest';

import type { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import {
  founding,
  foundingDesk,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskBenchNoChatSettingsError } from '#src/tasks/chat/errors.ts';
import type { ChatMessageSettings } from '#src/tasks/definitions/task-chat-settings/task-chat-settings.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** What `OwnedTaskChats.send` does with the settings a message carries. */
export class OwnedChatSettingsCases {
  static define(services: () => TaskServicesWorld): void {
    describe('StoredOwnedTaskChats settings', () => {
      OwnedChatSettingsCases.refusesBenches(services);
      OwnedChatSettingsCases.takesEmptySettings(services);
      OwnedChatSettingsCases.announcesChanges(services);
    });
  }

  private static send(
    services: TaskServicesWorld,
    taskId: string,
    settings: ChatMessageSettings,
  ) {
    return services.chats.send({
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      taskId,
      text: 'Think harder.',
      imageIds: [],
      sendNow: false,
      settings,
    });
  }

  private static refusesBenches(services: () => TaskServicesWorld): void {
    it.each([
      { bench: 'that does not take settings', removed: false },
      { bench: 'that was removed', removed: true },
    ])(
      'refuses settings for a bench $bench, and stores nothing',
      async ({ removed }) => {
        const { task } = await services().chatClaimed();
        if (removed) {
          services().capableBenches.allowChatSettings(taskIds.deskBench);
          await services().world.removeBench(taskIds.deskBench);
        }

        await expect(
          OwnedChatSettingsCases.send(services(), task.id, { model: 'opus' }),
        ).rejects.toThrow(TaskBenchNoChatSettingsError);

        expect(
          await services().world.chatMessages.pending({
            ...founding,
            taskId: task.id,
          }),
        ).toEqual([]);
        expect(await services().stored(task.id)).toMatchObject({
          model: null,
        });
      },
    );
  }

  private static takesEmptySettings(services: () => TaskServicesWorld): void {
    it('stores a message with empty settings for a bench that does not take settings, and keeps the chat’s choice', async () => {
      const { task } = await services().chatClaimed();

      await OwnedChatSettingsCases.send(services(), task.id, {});

      expect(
        await services().world.chatMessages.pending({
          ...founding,
          taskId: task.id,
        }),
      ).toMatchObject([{ text: 'Think harder.' }]);
      expect(await services().stored(task.id)).toMatchObject({
        model: null,
        effort: null,
      });
    });
  }

  private static announcesChanges(services: () => TaskServicesWorld): void {
    it.each([
      {
        chat: 'a held chat whose choice changes',
        resumable: false,
        settings: { model: 'opus' },
        announced: [{ state: 'running' }],
      },
      {
        chat: 'a held chat whose choice stays',
        resumable: false,
        settings: { model: null },
        announced: [],
      },
      {
        chat: 'a resumable chat whose choice changes',
        resumable: true,
        settings: { model: 'opus' },
        announced: [{ state: 'queued' }],
      },
    ])(
      'tells the listeners of $chat as often as it changed',
      async ({ resumable, settings, announced }) => {
        const { task, claimId } = await services().chatClaimed();
        services().capableBenches.allowChatSettings(taskIds.deskBench);
        if (resumable) {
          await services().benchQueue.update({
            ...foundingDesk,
            taskId: task.id,
            claimId,
            state: 'resumable',
          });
        }
        const before = services().heard.changes.length;

        await OwnedChatSettingsCases.send(services(), task.id, settings);

        expect(services().heard.changes.slice(before)).toMatchObject(announced);
      },
    );
  }
}
