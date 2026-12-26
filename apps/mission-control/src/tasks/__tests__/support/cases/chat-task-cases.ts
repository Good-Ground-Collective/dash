import { expect, it } from 'vitest';

import { ChatListingCases } from '#src/tasks/__tests__/support/cases/chat-listing/chat-listing-cases.ts';
import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** What the task rows do for a chat: its slot, its way back from `resumable`, its interrupt, and its close. */
export class ChatTaskCases {
  static define(world: () => TaskWorld): void {
    ChatTaskCases.releasesItsSlotWhenResumable(world);
    ChatTaskCases.resumesOnlyAResumableChatOfTheOwner(world);
    ChatTaskCases.tellsAnInterruptOnce(world);
    ChatTaskCases.leavesChatsOutOfOffersAndClaimsWhenToldTo(world);
    ChatTaskCases.closesOnlyChatsResumableLongEnough(world);
    ChatTaskCases.neverTimesAChatOut(world);
    ChatTaskCases.findsOpenTasksOfASession(world);
    ChatTaskCases.cancelsAResumableChat(world);
    ChatListingCases.define(world);
  }

  private static async resumableChat(
    world: TaskWorld,
    changes: { resumableAt?: Date; ownerUserId?: string } = {},
  ): Promise<Task> {
    const { resumableAt = TaskFixtures.after(10), ownerUserId = taskIds.ada } =
      changes;
    const chat = await TaskQueueing.claimed(world, {
      now: TaskFixtures.after(1),
      kind: 'chat',
      ownerUserId,
    });
    const result = await world.tasks.applyUpdate({
      taskId: chat.id,
      claimId: TaskQueueing.claimIdOf(chat),
      state: 'resumable',
      sessionId: 'session-1',
      now: resumableAt,
    });
    if (result.kind !== 'held') {
      throw new TypeError('The update did not reach the chat');
    }
    return result.task;
  }

  private static releasesItsSlotWhenResumable(world: () => TaskWorld): void {
    it('stops holding a chat reported resumable, so its bench has both slots for other tasks', async () => {
      const chat = await ChatTaskCases.resumableChat(world());

      expect(chat).toMatchObject({
        state: 'resumable',
        sessionId: 'session-1',
        resumableAt: TaskFixtures.after(10),
      });
      expect(await world().tasks.held(taskIds.deskBench)).toEqual([]);
      for (const offset of [0, 1]) {
        const queued = await TaskQueueing.queue(world(), {
          queuedAt: TaskFixtures.after(20 + offset),
        });
        const claim = await world().tasks.claim({
          benchId: taskIds.deskBench,
          taskId: queued.id,
          now: TaskFixtures.after(30),
        });
        expect(claim.kind).toBe('claimed');
      }
    });
  }

  private static resumesOnlyAResumableChatOfTheOwner(
    world: () => TaskWorld,
  ): void {
    it('queues the resumable chat of its workspace again, keeping its session, and nothing else', async () => {
      const chat = await ChatTaskCases.resumableChat(world());
      const research = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(2),
      });

      expect(
        await world().chatTasks.resume({
          workspaceId: taskIds.otherWorkspace,
          taskId: chat.id,
        }),
      ).toBeNull();
      expect(
        await world().chatTasks.resume({
          workspaceId: foundingWorkspaceId,
          taskId: research.id,
        }),
      ).toBeNull();

      const queued = await world().chatTasks.resume({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
      });
      expect(queued).toMatchObject({
        state: 'queued',
        sessionId: 'session-1',
        claimId: null,
        leaseExpiresAt: null,
        resumableAt: null,
      });
      expect(
        (await world().tasks.offers(taskIds.deskBench, 10)).map(
          (task) => task.id,
        ),
      ).toEqual([chat.id]);
    });
  }

  private static tellsAnInterruptOnce(world: () => TaskWorld): void {
    it('keeps the first interrupt of a held chat until the bench takes it, once, under its own claim', async () => {
      const chat = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(1),
        kind: 'chat',
      });
      const claimId = TaskQueueing.claimIdOf(chat);
      const asked = { workspaceId: foundingWorkspaceId, taskId: chat.id };

      expect(
        await world().chatTasks.requestInterrupt({
          ...asked,
          workspaceId: taskIds.otherWorkspace,
          now: TaskFixtures.after(2),
        }),
      ).toBeNull();
      expect(
        await world().chatTasks.requestInterrupt({
          ...asked,
          now: TaskFixtures.after(3),
        }),
      ).toMatchObject({ interruptRequestedAt: TaskFixtures.after(3) });

      expect(
        await world().chatTasks.takeInterrupt({
          taskId: chat.id,
          claimId: crypto.randomUUID(),
        }),
      ).toBe(false);
      expect(
        await world().chatTasks.takeInterrupt({ taskId: chat.id, claimId }),
      ).toBe(true);
      expect(
        await world().chatTasks.takeInterrupt({ taskId: chat.id, claimId }),
      ).toBe(false);
    });

    it('has nothing to interrupt in a research task or a queued chat', async () => {
      const research = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(1),
      });
      const queued = await TaskQueueing.queue(world(), { kind: 'chat' });

      for (const task of [research, queued]) {
        expect(
          await world().chatTasks.requestInterrupt({
            workspaceId: foundingWorkspaceId,
            taskId: task.id,
            now: TaskFixtures.after(2),
          }),
        ).toBeNull();
      }
    });
  }

  private static leavesChatsOutOfOffersAndClaimsWhenToldTo(
    world: () => TaskWorld,
  ): void {
    it('leaves queued chats out of the offers and refuses to claim them when chat is off, and offers them otherwise', async () => {
      const chat = await TaskQueueing.queue(world(), {
        kind: 'chat',
        queuedAt: TaskFixtures.after(1),
      });
      const research = await TaskQueueing.queue(world(), {
        queuedAt: TaskFixtures.after(2),
      });

      const withoutChats = await world().tasks.offers(taskIds.deskBench, 1, {
        chat: false,
      });
      expect(withoutChats.map((task) => task.id)).toEqual([research.id]);
      expect(
        (await world().tasks.offers(taskIds.deskBench, 10)).map(
          (task) => task.id,
        ),
      ).toEqual([chat.id, research.id]);

      const refused = await world().tasks.claim({
        benchId: taskIds.deskBench,
        taskId: chat.id,
        now: TaskFixtures.after(3),
        chat: false,
      });
      expect(refused.kind).toBe('unavailable');
      const claimed = await world().tasks.claim({
        benchId: taskIds.deskBench,
        taskId: chat.id,
        now: TaskFixtures.after(3),
        chat: true,
      });
      expect(claimed.kind).toBe('claimed');
    });
  }

  private static closesOnlyChatsResumableLongEnough(
    world: () => TaskWorld,
  ): void {
    it('lists and closes as done only the chats that became resumable before the cutoff', async () => {
      const old = await ChatTaskCases.resumableChat(world(), {
        resumableAt: TaskFixtures.after(10),
      });
      const recent = await ChatTaskCases.resumableChat(world(), {
        resumableAt: TaskFixtures.after(500),
      });
      const cutoff = TaskFixtures.after(100);

      const listed = await world().chatTasks.resumableBefore(cutoff);
      expect(listed.map((task) => task.id)).toEqual([old.id]);

      expect(
        await world().chatTasks.closeIdle({
          taskId: recent.id,
          resumableBefore: cutoff,
          now: TaskFixtures.after(600),
        }),
      ).toBeNull();
      const closed = await world().chatTasks.closeIdle({
        taskId: old.id,
        resumableBefore: cutoff,
        now: TaskFixtures.after(600),
      });
      expect(closed).toMatchObject({
        state: 'done',
        endedAt: TaskFixtures.after(600),
        claimId: null,
      });
      expect(
        await world().chatTasks.closeIdle({
          taskId: old.id,
          resumableBefore: cutoff,
          now: TaskFixtures.after(700),
        }),
      ).toBeNull();
    });
  }

  private static neverTimesAChatOut(world: () => TaskWorld): void {
    it('leaves a chat out of the tasks that ran over time, as long as it runs', async () => {
      const chat = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(1),
        kind: 'chat',
      });
      const research = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(1),
      });
      const wayLater = new Date(
        TaskFixtures.after(1).getTime() +
          taskLimits.taskTimeLimitMs +
          taskLimits.leaseTtlMs * 2,
      );

      const late = await world().tasks.overTime(wayLater);

      expect(late.map((task) => task.id)).toEqual([research.id]);
      expect(chat.state).toBe('running');
    });
  }

  private static findsOpenTasksOfASession(world: () => TaskWorld): void {
    it('finds the open tasks that ran under a session on the benches a person paired, and no ended ones', async () => {
      const chat = await ChatTaskCases.resumableChat(world());
      const ended = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(2),
      });
      await world().tasks.finish({
        benchId: taskIds.deskBench,
        taskId: ended.id,
        claimId: TaskQueueing.claimIdOf(ended),
        outcome: 'done',
        sessionId: 'session-1',
        now: TaskFixtures.after(3),
      });

      const found = await world().chatTasks.openForSession({
        benchOwnerUserId: taskIds.ada,
        sessionId: 'session-1',
      });

      expect(found.map((task) => task.id)).toEqual([chat.id]);
    });

    it('goes by who paired the bench, not by who started the task', async () => {
      const chat = await ChatTaskCases.resumableChat(world(), {
        ownerUserId: taskIds.grace,
      });
      const sessionOf = (benchOwnerUserId: string) =>
        world().chatTasks.openForSession({
          benchOwnerUserId,
          sessionId: 'session-1',
        });

      const onAdasBench = await sessionOf(taskIds.ada);

      expect(onAdasBench.map((task) => task.id)).toEqual([chat.id]);
      await expect(sessionOf(taskIds.grace)).resolves.toEqual([]);
    });
  }

  private static cancelsAResumableChat(world: () => TaskWorld): void {
    it('lets the owner cancel a resumable chat at once', async () => {
      const chat = await ChatTaskCases.resumableChat(world());

      const cancelled = await world().tasks.cancelQueued({
        workspaceId: foundingWorkspaceId,
        taskId: chat.id,
        now: TaskFixtures.after(20),
      });

      expect(cancelled).toMatchObject({ state: 'cancelled' });
    });
  }
}
