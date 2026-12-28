import { describe, expect, it } from 'vitest';

import { MissionRunFixtures } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-run-fixtures.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskClaimResult } from '#src/tasks/contracts/task-operations.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Whether a bench is given a mission its owner paused. */
export class MissionRunClaimCases {
  static run(world: () => TaskWorld): void {
    MissionRunClaimCases.pausedWhileQueued(world);
    MissionRunClaimCases.talkedToWhilePaused(world);
    MissionRunClaimCases.resumed(world);
  }

  private static pausedWhileQueued(world: () => TaskWorld): void {
    describe('a mission paused while queued', () => {
      it('is neither offered to nor claimable by its bench', async () => {
        const task = await MissionRunClaimCases.paused(world());

        await expect(MissionRunClaimCases.offered(world())).resolves.toEqual(
          [],
        );
        await expect(
          MissionRunClaimCases.claim(world(), task),
        ).resolves.toEqual({ kind: 'unavailable' });
      });

      it('is held back again once the bench has the owner’s message', async () => {
        const task = await MissionRunClaimCases.paused(world());
        const message = await MissionRunClaimCases.say(world(), task);

        await world().chatMessages.acknowledge({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
          ids: [message],
          now: MissionRunFixtures.at(2),
        });

        await expect(MissionRunClaimCases.offered(world())).resolves.toEqual(
          [],
        );
        await expect(
          MissionRunClaimCases.claim(world(), task),
        ).resolves.toEqual({ kind: 'unavailable' });
      });
    });
  }

  private static talkedToWhilePaused(world: () => TaskWorld): void {
    describe('a paused mission with an unread owner message', () => {
      it.each([false, true])(
        'is taken by its bench and told to pause (served: %s)',
        async (served) => {
          const task = await MissionRunClaimCases.paused(world());
          await MissionRunClaimCases.say(world(), task);
          if (served) {
            await world().chatMessages.serve({
              workspaceId: foundingWorkspaceId,
              taskId: task.id,
              take: 'all',
              now: MissionRunFixtures.at(1),
            });
          }

          await expect(MissionRunClaimCases.offered(world())).resolves.toEqual([
            task.id,
          ]);
          const claimId = await MissionRunFixtures.claim(world(), task);

          await expect(
            world().missionRunControls.take({
              workspaceId: foundingWorkspaceId,
              taskId: task.id,
              claimId,
              now: MissionRunFixtures.at(2),
            }),
          ).resolves.toMatchObject({
            control: 'pause',
            task: { pausedAt: MissionRunFixtures.at(0) },
          });
        },
      );
    });
  }

  private static resumed(world: () => TaskWorld): void {
    describe('a paused mission its owner resumed', () => {
      it('is offered and claimable again', async () => {
        const task = await MissionRunClaimCases.paused(world());

        await world().missionRunControls.resume({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
          now: MissionRunFixtures.at(1),
        });

        await expect(MissionRunClaimCases.offered(world())).resolves.toEqual([
          task.id,
        ]);
        await expect(
          MissionRunClaimCases.claim(world(), task),
        ).resolves.toMatchObject({ kind: 'claimed' });
      });

      it('is offered while the resume has not been told', async () => {
        const task = await MissionRunFixtures.queued(world());
        const claimId = await MissionRunFixtures.claim(world(), task);
        const controls = world().missionRunControls;
        const request = {
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
          now: MissionRunFixtures.at(2),
        };
        await controls.pause(request);
        await controls.take({ ...request, claimId });
        await controls.resume(request);
        await world().tasks.applyUpdate({
          ...request,
          claimId,
          state: 'resumable',
        });

        await world().chatTasks.resume({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
        });

        await expect(MissionRunClaimCases.offered(world())).resolves.toEqual([
          task.id,
        ]);
        await expect(
          MissionRunClaimCases.claim(world(), task),
        ).resolves.toMatchObject({
          task: {
            pausedAt: MissionRunFixtures.at(2),
            resumeRequestedAt: MissionRunFixtures.at(2),
          },
        });
      });
    });
  }

  private static async paused(world: TaskWorld): Promise<Task> {
    const task = await MissionRunFixtures.queued(world);
    await world.missionRunControls.pause({
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
      now: MissionRunFixtures.at(0),
    });
    return task;
  }

  private static async say(world: TaskWorld, task: Task): Promise<string> {
    const { message } = await world.chatMessages.recordMessage({
      workspaceId: foundingWorkspaceId,
      authorUserId: taskIds.ada,
      taskId: task.id,
      text: 'Before you start',
      imageIds: [],
      sendNow: false,
      now: MissionRunFixtures.at(0),
    });
    return message.id;
  }

  private static async offered(world: TaskWorld): Promise<string[]> {
    const offers = await world.tasks.offers(
      { workspaceId: foundingWorkspaceId, benchId: taskIds.deskBench },
      10,
    );
    return offers.map((task) => task.id);
  }

  private static claim(world: TaskWorld, task: Task): Promise<TaskClaimResult> {
    return world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      taskId: task.id,
      now: MissionRunFixtures.at(1),
    });
  }
}
