import { describe, expect, it } from 'vitest';

import { MissionRunFixtures } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-run-fixtures.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** A mission claimed at 1 second, whose lease has lapsed by 200 seconds. */
class LapsedMissions {
  static at(seconds: number): Date {
    return MissionRunFixtures.at(seconds);
  }

  static async lapsing(world: TaskWorld) {
    const task = await MissionRunFixtures.queued(world);
    const claimId = await MissionRunFixtures.claim(world, task);
    return { task, claimId };
  }

  static release(world: TaskWorld, taskId: string, seconds = 200) {
    return world.chatTasks.releaseLapsed({
      taskId,
      leaseExpiredBefore: LapsedMissions.at(seconds),
      now: LapsedMissions.at(seconds),
    });
  }
}

/** How the sweep takes a mission off a bench that stopped renewing, and finds it again. */
export class MissionLapseCases {
  static run(world: () => TaskWorld): void {
    MissionLapseCases.releases(world);
    MissionLapseCases.pauses(world);
    MissionLapseCases.spares(world);
    MissionLapseCases.exempts(world);
    MissionLapseCases.listsOpenOnes(world);
  }

  private static releases(world: () => TaskWorld): void {
    describe('release of a lapsed mission', () => {
      it('makes it resumable, keeping its session and dropping its claim', async () => {
        const { task, claimId } = await LapsedMissions.lapsing(world());
        await world().tasks.applyUpdate({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
          claimId,
          state: 'waiting_on_you',
          questionId: 'question-1',
          sessionId: 'session-1',
          now: LapsedMissions.at(2),
        });

        const released = await LapsedMissions.release(world(), task.id);

        expect(released).toMatchObject({
          state: 'resumable',
          sessionId: 'session-1',
          claimId: null,
          leaseExpiresAt: null,
          questionId: null,
          resumableAt: LapsedMissions.at(200),
          endedAt: null,
          failureReason: null,
        });
        const listed = await world().chatTasks.resumableMissions();
        expect(listed.map(({ id }) => id)).toEqual([task.id]);
      });

      it.each(['stop', 'cancel'] as const)(
        'cancels it when a %s waits',
        async (request) => {
          const { task } = await LapsedMissions.lapsing(world());
          if (request === 'stop') {
            await world().missionRunControls.requestStop({
              workspaceId: foundingWorkspaceId,
              taskId: task.id,
              now: LapsedMissions.at(3),
            });
          } else {
            await world().tasks.requestCancel({
              workspaceId: foundingWorkspaceId,
              taskId: task.id,
              now: LapsedMissions.at(3),
            });
          }

          expect(await LapsedMissions.release(world(), task.id)).toMatchObject({
            state: 'cancelled',
            endedAt: LapsedMissions.at(200),
            resumableAt: null,
            claimId: null,
          });
        },
      );
    });
  }

  private static pauses(world: () => TaskWorld): void {
    describe('release of a lapsed mission whose pause was not taken', () => {
      it('pauses it when a pause its bench never took waits', async () => {
        const { task } = await LapsedMissions.lapsing(world());
        await world().missionRunControls.pause({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
          now: LapsedMissions.at(3),
        });

        expect(await LapsedMissions.release(world(), task.id)).toMatchObject({
          state: 'resumable',
          pausedAt: LapsedMissions.at(200),
          pauseRequestedAt: null,
        });
      });
    });
  }

  private static spares(world: () => TaskWorld): void {
    describe('release leaves alone', () => {
      it('a mission whose lease has not ended, and a plain chat', async () => {
        const { task } = await LapsedMissions.lapsing(world());
        const plain = await TaskQueueing.claimed(world(), {
          now: LapsedMissions.at(1),
          kind: 'chat',
          benchId: taskIds.spareBench,
        });

        expect(await LapsedMissions.release(world(), task.id, 60)).toBeNull();
        expect(await LapsedMissions.release(world(), plain.id)).toBeNull();
        expect(await world().chatTasks.resumableMissions()).toEqual([]);
      });
    });
  }

  private static exempts(world: () => TaskWorld): void {
    describe('limits a mission is exempt from', () => {
      it('is not listed or closed as a chat nobody came back to', async () => {
        const { task } = await LapsedMissions.lapsing(world());
        await LapsedMissions.release(world(), task.id);
        const later = LapsedMissions.at(
          taskLimits.chatResumableMs / 1000 + 300,
        );

        expect(await world().chatTasks.resumableBefore(later)).toEqual([]);
        expect(
          await world().chatTasks.closeIdle({
            taskId: task.id,
            resumableBefore: later,
            now: later,
          }),
        ).toBeNull();
      });

      it('is not listed as silent, while a silent plain chat is', async () => {
        await LapsedMissions.lapsing(world());
        const plain = await TaskQueueing.claimed(world(), {
          now: LapsedMissions.at(1),
          kind: 'chat',
          benchId: taskIds.spareBench,
        });
        const later = LapsedMissions.at(30 * 24 * 60 * 60);

        const silent = await world().tasks.silent(later);

        expect(silent.map(({ id }) => id)).toEqual([plain.id]);
      });

      it('is never over time', async () => {
        await LapsedMissions.lapsing(world());

        expect(
          await world().tasks.overTime(LapsedMissions.at(30 * 24 * 60 * 60)),
        ).toEqual([]);
      });
    });
  }

  private static listsOpenOnes(world: () => TaskWorld): void {
    describe('open missions', () => {
      it('keeps the workspace of a mission whose bench was removed', async () => {
        const { task } = await LapsedMissions.lapsing(world());
        await world().removeBench(taskIds.deskBench);

        const open = await world().missionRunControls.allOpen();

        expect(
          open.map(({ id, benchId, workspaceId }) => ({
            id,
            benchId,
            workspaceId,
          })),
        ).toEqual([
          { id: task.id, benchId: null, workspaceId: foundingWorkspaceId },
        ]);
      });

      it('lists unended missions only', async () => {
        const { task } = await LapsedMissions.lapsing(world());
        await TaskQueueing.queue(world(), { kind: 'chat' });

        const open = await world().missionRunControls.allOpen();
        expect(
          open.map((mission) => [mission.id, mission.workspaceId]),
        ).toEqual([[task.id, foundingWorkspaceId]]);

        await world().missionRunControls.requestStop({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
          now: LapsedMissions.at(3),
        });
        await LapsedMissions.release(world(), task.id);
        expect(await world().missionRunControls.allOpen()).toEqual([]);
      });
    });
  }
}
