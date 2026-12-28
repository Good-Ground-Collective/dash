import { describe, expect, it } from 'vitest';

import { MissionRunFixtures } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-run-fixtures.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** What becomes of a mission its bench reports `resumable`, releasing it. */
export class MissionRunReleaseCases {
  static run(world: () => TaskWorld): void {
    MissionRunReleaseCases.stopping(world);
    MissionRunReleaseCases.cancelling(world);
    MissionRunReleaseCases.pausing(world);
    MissionRunReleaseCases.undisturbed(world);
  }

  private static pausing(world: () => TaskWorld): void {
    describe('release of a mission whose pause was not taken', () => {
      it('leaves it resumable and paused', async () => {
        const task = await MissionRunFixtures.queued(world());
        const claimId = await MissionRunFixtures.claim(world(), task);
        await world().missionRunControls.pause({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
          now: MissionRunFixtures.at(2),
        });

        await expect(
          world().tasks.applyUpdate({
            workspaceId: foundingWorkspaceId,
            taskId: task.id,
            claimId,
            state: 'resumable',
            now: MissionRunFixtures.at(4),
          }),
        ).resolves.toMatchObject({
          task: {
            state: 'resumable',
            pausedAt: MissionRunFixtures.at(4),
            pauseRequestedAt: null,
          },
        });
      });
    });
  }

  private static stopping(world: () => TaskWorld): void {
    describe('release of a mission asked to stop', () => {
      it.each([false, true])(
        'cancels it, whether or not its bench heard the stop (%s)',
        async (heard) => {
          const task = await MissionRunFixtures.queued(world());
          const claimId = await MissionRunFixtures.claim(world(), task);
          const controls = world().missionRunControls;
          await controls.requestStop({
            workspaceId: foundingWorkspaceId,
            taskId: task.id,
            now: MissionRunFixtures.at(2),
          });
          if (heard) {
            await controls.take({
              workspaceId: foundingWorkspaceId,
              taskId: task.id,
              claimId,
              now: MissionRunFixtures.at(3),
            });
          }

          const released = await world().tasks.applyUpdate({
            workspaceId: foundingWorkspaceId,
            taskId: task.id,
            claimId,
            state: 'resumable',
            now: MissionRunFixtures.at(4),
          });

          expect(released).toMatchObject({
            kind: 'held',
            task: {
              state: 'cancelled',
              endedAt: MissionRunFixtures.at(4),
              resumableAt: null,
              stopRequestedAt: MissionRunFixtures.at(2),
            },
          });
          await expect(
            world().tasks.claim({
              workspaceId: foundingWorkspaceId,
              benchId: taskIds.deskBench,
              taskId: task.id,
              now: MissionRunFixtures.at(5),
            }),
          ).resolves.toMatchObject({ kind: 'unavailable' });
        },
      );
    });
  }

  private static cancelling(world: () => TaskWorld): void {
    describe('release of a mission asked to cancel', () => {
      it('cancels it', async () => {
        const task = await MissionRunFixtures.queued(world());
        const claimId = await MissionRunFixtures.claim(world(), task);
        await world().tasks.requestCancel({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
          now: MissionRunFixtures.at(2),
        });

        await expect(
          world().tasks.applyUpdate({
            workspaceId: foundingWorkspaceId,
            taskId: task.id,
            claimId,
            state: 'resumable',
            now: MissionRunFixtures.at(4),
          }),
        ).resolves.toMatchObject({
          task: {
            state: 'cancelled',
            endedAt: MissionRunFixtures.at(4),
            resumableAt: null,
          },
        });
      });
    });
  }

  private static undisturbed(world: () => TaskWorld): void {
    describe('release of a mission not asked to stop', () => {
      it('leaves it resumable', async () => {
        const task = await MissionRunFixtures.queued(world());
        const claimId = await MissionRunFixtures.claim(world(), task);

        await expect(
          world().tasks.applyUpdate({
            workspaceId: foundingWorkspaceId,
            taskId: task.id,
            claimId,
            state: 'resumable',
            now: MissionRunFixtures.at(4),
          }),
        ).resolves.toMatchObject({
          task: {
            state: 'resumable',
            endedAt: null,
            resumableAt: MissionRunFixtures.at(4),
          },
        });
      });
    });
  }
}
