import { describe, expect, it } from 'vitest';

import type { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import {
  TaskAlreadyEndedError,
  TaskMessageAlreadyTakenError,
  TaskMessageNotFoundError,
  TaskNotChatError,
  TaskNotFoundError,
} from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** What `OwnedTaskChats.edit` changes and refuses. */
export class OwnedChatEditCases {
  static define(services: () => TaskServicesWorld): void {
    describe('StoredOwnedTaskChats edits', () => {
      OwnedChatEditCases.changesWaitingMessage(services);
      OwnedChatEditCases.refusesLinesAndChats(services);
      OwnedChatEditCases.refusesSomeoneElsesMessage(services);
      OwnedChatEditCases.refusesEndedAndResearch(services);
    });
  }

  private static changesWaitingMessage(
    services: () => TaskServicesWorld,
  ): void {
    it.each([false, true])(
      'changes a waiting message and tells the listeners, with sendNow %s',
      async (sendNow) => {
        const { task, claimId } = await services().chatClaimed();
        await services().said(task.id, 'Old');

        const entry = await services().edited({ taskId: task.id, sendNow });

        expect(entry).toMatchObject({ seq: 1, text: 'New', sendNow });
        expect(services().chatEvents.edits).toEqual([
          { taskId: task.id, seq: 1 },
        ]);
        const served = await services().benchChat.serve({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
          taskId: task.id,
          claimId,
          take: sendNow ? 'urgent' : 'all',
        });
        expect(served.messages).toMatchObject([{ text: 'New', sendNow }]);
      },
    );
  }

  private static refusesLinesAndChats(services: () => TaskServicesWorld): void {
    it('refuses a fetched message, a line that is not a message and another workspace’s chat', async () => {
      const { task, claimId } = await services().chatClaimed();
      const claim = { benchId: taskIds.deskBench, taskId: task.id, claimId };
      await services().said(task.id, 'Old');
      await services().benchChat.storeEntries({
        workspaceId: foundingWorkspaceId,
        ...claim,
        entries: [{ seq: 1, role: 'agent', text: 'Hi' }],
      });
      await services().benchChat.serve({
        workspaceId: foundingWorkspaceId,
        ...claim,
        take: 'all',
      });
      const edit = (seq: number) => services().edited({ taskId: task.id, seq });

      await expect(edit(1)).rejects.toThrow(TaskMessageAlreadyTakenError);
      await expect(edit(2)).rejects.toThrow(TaskMessageNotFoundError);
      await expect(edit(3)).rejects.toThrow(TaskMessageNotFoundError);
      await expect(
        services().edited({
          taskId: task.id,
          workspaceId: taskIds.otherWorkspace,
        }),
      ).rejects.toThrow(TaskNotFoundError);
      expect(services().chatEvents.edits).toEqual([]);
    });
  }

  private static refusesSomeoneElsesMessage(
    services: () => TaskServicesWorld,
  ): void {
    it('refuses a member the waiting message of someone else, and changes nothing', async () => {
      const { task } = await services().chatClaimed();
      await services().said(task.id, 'Old');

      await expect(
        services().edited({ taskId: task.id, userId: taskIds.grace }),
      ).rejects.toThrow(TaskMessageNotFoundError);
      expect(
        await services().world.chatMessages.pending({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
        }),
      ).toMatchObject([{ text: 'Old', sendNow: false }]);
      expect(services().chatEvents.edits).toEqual([]);
    });
  }

  private static refusesEndedAndResearch(
    services: () => TaskServicesWorld,
  ): void {
    it('refuses an ended chat and a task that is not a chat', async () => {
      const { task, claimId } = await services().chatClaimed();
      await services().said(task.id, 'Old');
      const research = await services().asked();
      await services().benchQueue.finish({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: task.id,
        claimId,
        outcome: 'done',
      });

      await expect(services().edited({ taskId: task.id })).rejects.toThrow(
        TaskAlreadyEndedError,
      );
      await expect(services().edited({ taskId: research.id })).rejects.toThrow(
        TaskNotChatError,
      );
    });
  }
}
