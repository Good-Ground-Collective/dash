import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** What a bench is told of its chats: every one that has not ended. */
export class ChatListingCases {
  static define(world: () => TaskWorld): void {
    ChatListingCases.listsTheOpenChatsOfABench(world);
  }

  private static listsTheOpenChatsOfABench(world: () => TaskWorld): void {
    it('lists the chats of a bench that have not ended, whichever open state, and no research task, ended chat or other bench’s chat', async () => {
      const resumable = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(1),
        kind: 'chat',
      });
      await world().tasks.applyUpdate({
        workspaceId: foundingWorkspaceId,
        taskId: resumable.id,
        claimId: TaskQueueing.claimIdOf(resumable),
        state: 'resumable',
        now: TaskFixtures.after(2),
      });
      const held = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(3),
        kind: 'chat',
      });
      const queued = await TaskQueueing.queue(world(), {
        kind: 'chat',
        benchId: taskIds.deskBench,
        queuedAt: TaskFixtures.after(4),
      });
      await TaskQueueing.claimed(world(), { now: TaskFixtures.after(5) });
      const cancelled = await TaskQueueing.queue(world(), {
        kind: 'chat',
        benchId: taskIds.deskBench,
        queuedAt: TaskFixtures.after(6),
      });
      await world().tasks.cancelQueued({
        workspaceId: foundingWorkspaceId,
        taskId: cancelled.id,
        now: TaskFixtures.after(7),
      });
      await TaskQueueing.queue(world(), {
        kind: 'chat',
        benchId: taskIds.spareBench,
        queuedAt: TaskFixtures.after(8),
      });

      const listed = await world().chatTasks.openForBench({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
      });

      expect(listed.map((chat) => [chat.id, chat.state])).toEqual([
        [resumable.id, 'resumable'],
        [held.id, 'running'],
        [queued.id, 'queued'],
      ]);
    });
  }
}
