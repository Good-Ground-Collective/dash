import { describe, expect, it, vi } from 'vitest';

import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { otherWorkspaceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { LiveTaskQuestionWatch } from '#src/tasks/chat/services/task-question-watch/task-question-watch.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** A chat of `ownerUserId` on the bench, whose agent runs under `session-1`. */
class SessionChat {
  static async on(
    world: InMemoryTaskWorld,
    props: { benchId: string; ownerUserId: string },
  ): Promise<Task> {
    const chat = await TaskQueueing.claimed(world, {
      ...props,
      kind: 'chat',
      now: TaskFixtures.after(1),
    });
    const result = await world.tasks.applyUpdate({
      workspaceId: foundingWorkspaceId,
      taskId: chat.id,
      claimId: TaskQueueing.claimIdOf(chat),
      state: 'running',
      sessionId: 'session-1',
      now: TaskFixtures.after(2),
    });
    if (result.kind !== 'held') {
      throw new TypeError('The update did not reach the chat');
    }
    return result.task;
  }
}

describe.each(['needs-you.opened', 'question.closed'])(
  'LiveTaskQuestionWatch on %s',
  (type) => {
    it('announces the chat another member started on the bench of the person told, and none on someone else’s, whatever workspace the event names', async () => {
      const world = new InMemoryTaskWorld();
      await world.claudeTokens.holdOwnTokens();
      const gracesOnAdasBench = await SessionChat.on(world, {
        benchId: taskIds.deskBench,
        ownerUserId: taskIds.grace,
      });
      await SessionChat.on(world, {
        benchId: taskIds.graceBench,
        ownerUserId: taskIds.ada,
      });
      const liveEvents = new InProcessLiveEvents();
      const announced: string[] = [];
      new LiveTaskQuestionWatch({
        liveEvents,
        chatTasks: world.chatTasks,
        announcements: {
          announce: async ({ task }) => {
            announced.push(task.id);
          },
          announceThread: async () => {},
        },
      }).start();

      liveEvents.publish({
        type,
        audience: {
          kind: 'person',
          userId: taskIds.ada,
          workspaceId: otherWorkspaceId,
        },
        data: { sessionId: 'session-1' },
      });

      await vi.waitFor(() => {
        expect(announced).toEqual([gracesOnAdasBench.id]);
      });
    });
  },
);
