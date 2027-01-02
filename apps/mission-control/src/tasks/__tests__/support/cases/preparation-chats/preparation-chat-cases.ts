import { expect, it } from 'vitest';

import type { NewTask } from '#src/tasks/contracts/task.ts';
import { PreparationChatAlreadyOpenError } from '#src/tasks/errors.ts';
import { MissionFixtures } from '#src/tasks/__tests__/support/missions/mission-fixtures.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { objectiveId, scopeKind, scopeId } = MissionFixtures.ASKED;

const preparation = {
  kind: 'chat',
  preparationObjectiveId: objectiveId,
} as const satisfies Partial<NewTask>;

const mission = { kind: 'chat', mission: MissionFixtures.ASKED } as const;

const objectiveThread = TaskFixtures.thread({ scopeKind, scopeId });

/** Preparation chats: storing and finding them, keeping one open per objective, and what else they leave alone. */
export class PreparationChatCases {
  static define(world: () => TaskWorld): void {
    PreparationChatCases.storesTheObjective(world);
    PreparationChatCases.refusesASecondOpenChat(world);
    PreparationChatCases.leavesNoThreadWhenRefused(world);
    PreparationChatCases.takesAnotherOnceEnded(world);
    PreparationChatCases.leavesOtherObjectivesAlone(world);
    PreparationChatCases.takesOneBesideAMission(world);
    PreparationChatCases.leavesRoomForAMission(world);
    PreparationChatCases.findsTheOpenChat(world);
    PreparationChatCases.findsNoEndedOrOtherChat(world);
  }

  private static newThreadTask() {
    const { threadId: _, ...task } = TaskFixtures.task('', preparation);
    return { thread: objectiveThread, task };
  }

  private static storesTheObjective(world: () => TaskWorld): void {
    it('stores the objective a chat prepares, in one slot, listed with its chats', async () => {
      const { thread, task } = await world().tasks.insertInNewThread(
        PreparationChatCases.newThreadTask(),
      );

      expect(
        await world().tasks.find({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
        }),
      ).toMatchObject({
        preparationObjectiveId: objectiveId,
        mission: null,
        slotWeight: 1,
      });
      expect(
        await world().threads.listForObjective({
          workspaceId: foundingWorkspaceId,
          scopeId,
        }),
      ).toMatchObject([{ id: thread.id }]);
    });
  }

  private static refusesASecondOpenChat(world: () => TaskWorld): void {
    it('names the open preparation chat instead of storing a second, whoever asks', async () => {
      const first = await TaskQueueing.queue(world(), preparation);

      const second = TaskQueueing.queue(world(), {
        ...preparation,
        ownerUserId: taskIds.grace,
        benchId: taskIds.graceBench,
      });

      await expect(second).rejects.toThrow(PreparationChatAlreadyOpenError);
      await expect(second).rejects.toMatchObject({
        threadId: first.threadId,
        taskId: first.id,
      });
    });
  }

  private static leavesNoThreadWhenRefused(world: () => TaskWorld): void {
    it('leaves no thread behind a refused preparation chat', async () => {
      await world().tasks.insertInNewThread(
        PreparationChatCases.newThreadTask(),
      );

      await expect(
        world().tasks.insertInNewThread(PreparationChatCases.newThreadTask()),
      ).rejects.toThrow(PreparationChatAlreadyOpenError);

      expect(
        await world().threads.list({ workspaceId: foundingWorkspaceId }),
      ).toHaveLength(1);
    });
  }

  private static takesAnotherOnceEnded(world: () => TaskWorld): void {
    it('takes another preparation chat once the first has ended', async () => {
      const first = await TaskQueueing.queue(world(), preparation);
      await world().tasks.cancelQueued({
        workspaceId: foundingWorkspaceId,
        taskId: first.id,
        now: TaskFixtures.after(1),
      });

      await expect(
        TaskQueueing.queue(world(), preparation),
      ).resolves.toMatchObject({ preparationObjectiveId: objectiveId });
    });
  }

  private static leavesOtherObjectivesAlone(world: () => TaskWorld): void {
    it('keeps one preparation chat for each objective', async () => {
      await TaskQueueing.queue(world(), preparation);

      await expect(
        TaskQueueing.queue(world(), {
          ...preparation,
          preparationObjectiveId: 'E_another',
        }),
      ).resolves.toMatchObject({ preparationObjectiveId: 'E_another' });
    });
  }

  private static takesOneBesideAMission(world: () => TaskWorld): void {
    it('accepts a preparation chat on an objective whose mission is open', async () => {
      await TaskQueueing.queue(world(), mission);

      await expect(
        TaskQueueing.queue(world(), preparation),
      ).resolves.toMatchObject({ preparationObjectiveId: objectiveId });
    });
  }

  private static leavesRoomForAMission(world: () => TaskWorld): void {
    it('accepts a mission on an objective whose preparation chat is open', async () => {
      await TaskQueueing.queue(world(), preparation);

      await TaskQueueing.queue(world(), mission);

      expect(
        await world().missionRunControls.openForObjective({
          workspaceId: foundingWorkspaceId,
          objectiveId,
        }),
      ).toMatchObject({ mission: MissionFixtures.ASKED });
    });
  }

  private static findsTheOpenChat(world: () => TaskWorld): void {
    it('finds the open preparation chat of the objective', async () => {
      const first = await TaskQueueing.queue(world(), preparation);

      await expect(
        world().preparationChats.findOpen({
          workspaceId: foundingWorkspaceId,
          objectiveId,
        }),
      ).resolves.toEqual({ threadId: first.threadId, taskId: first.id });
    });
  }

  private static findsNoEndedOrOtherChat(world: () => TaskWorld): void {
    it('finds no chat that has ended, or of another objective or workspace', async () => {
      const first = await TaskQueueing.queue(world(), preparation);
      const find = (place: { workspaceId: string; objectiveId: string }) =>
        world().preparationChats.findOpen(place);

      await expect(
        find({
          workspaceId: foundingWorkspaceId,
          objectiveId: 'E_another',
        }),
      ).resolves.toBeNull();
      await expect(
        find({ workspaceId: taskIds.otherWorkspace, objectiveId }),
      ).resolves.toBeNull();

      await world().tasks.cancelQueued({
        workspaceId: foundingWorkspaceId,
        taskId: first.id,
        now: TaskFixtures.after(1),
      });
      await expect(
        find({ workspaceId: foundingWorkspaceId, objectiveId }),
      ).resolves.toBeNull();
    });
  }
}
