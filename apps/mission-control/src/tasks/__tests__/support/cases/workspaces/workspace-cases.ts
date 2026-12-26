import { describe, expect, it } from 'vitest';

import { MissionRunFixtures } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-run-fixtures.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const elsewhere = taskIds.otherWorkspace;

/** A task is reached through its own workspace only, and runs on a bench of that workspace only. */
export class WorkspaceCases {
  static define(world: () => TaskWorld): void {
    WorkspaceCases.refusesChatControls(world);
    WorkspaceCases.refusesMissionControls(world);
    WorkspaceCases.keepsTasksOffABenchElsewhere(world);
  }

  private static refusesChatControls(world: () => TaskWorld): void {
    describe('a chat asked about from another workspace', () => {
      it('is not cancelled or interrupted', async () => {
        const chat = await TaskQueueing.claimed(world(), {
          now: MissionRunFixtures.at(1),
          kind: 'chat',
        });
        const asked = {
          workspaceId: elsewhere,
          taskId: chat.id,
          now: MissionRunFixtures.at(2),
        };

        expect(await world().chatTasks.requestInterrupt(asked)).toBeNull();
        expect(await world().tasks.requestCancel(asked)).toBeNull();
        expect(await world().tasks.cancelQueued(asked)).toBeNull();
        expect(
          await world().tasks.find({
            workspaceId: foundingWorkspaceId,
            taskId: chat.id,
          }),
        ).toEqual(chat);
      });
    });
  }

  private static refusesMissionControls(world: () => TaskWorld): void {
    describe('a mission asked about from another workspace', () => {
      it('is not paused, resumed or stopped', async () => {
        const mission = await MissionRunFixtures.queued(world());
        const controls = world().missionRunControls;
        const asked = {
          workspaceId: elsewhere,
          taskId: mission.id,
          now: MissionRunFixtures.at(2),
        };

        expect(await controls.pause(asked)).toBeNull();
        expect(await controls.resume(asked)).toBeNull();
        expect(await controls.requestStop(asked)).toBeNull();
        expect(
          await world().tasks.find({
            workspaceId: foundingWorkspaceId,
            taskId: mission.id,
          }),
        ).toEqual(mission);
      });
    });
  }

  private static keepsTasksOffABenchElsewhere(world: () => TaskWorld): void {
    describe('a queued task whose bench is in another workspace', () => {
      it('is neither offered to the bench nor claimed by it, and keeps its own workspace', async () => {
        const task = await TaskQueueing.queue(world());
        await world().moveBench({
          benchId: taskIds.deskBench,
          workspaceId: elsewhere,
        });

        expect(await world().tasks.offers(taskIds.deskBench, 10)).toEqual([]);
        expect(
          await world().tasks.claim({
            benchId: taskIds.deskBench,
            taskId: task.id,
            now: MissionRunFixtures.at(1),
          }),
        ).toEqual({ kind: 'unavailable' });
        expect(
          await world().tasks.find({
            workspaceId: foundingWorkspaceId,
            taskId: task.id,
          }),
        ).toEqual(task);
      });
    });
  }
}
