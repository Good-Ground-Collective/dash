import { describe, expect, it } from 'vitest';

import { MissionRunFixtures } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-run-fixtures.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';

/** What a repository keeps of a mission's controls, in each state and under each claim. */
export class MissionRunControlCases {
  static run(world: () => TaskWorld): void {
    MissionRunControlCases.unheld(world);
    MissionRunControlCases.held(world);
    MissionRunControlCases.heldResume(world);
    MissionRunControlCases.heldRequestsNotTold(world);
    MissionRunControlCases.stopping(world);
    MissionRunControlCases.claiming(world);
  }

  private static held(world: () => TaskWorld): void {
    describe('mission controls of a held mission', () => {
      it('tells a pause once and marks the mission paused', async () => {
        const task = await MissionRunFixtures.queued(world());
        const claimId = await MissionRunFixtures.claim(world(), task);
        const controls = world().missionRunControls;
        const asked = await controls.pause({
          taskId: task.id,
          now: MissionRunFixtures.at(2),
        });
        const read = {
          taskId: task.id,
          claimId,
          now: MissionRunFixtures.at(3),
        };

        expect(asked).toMatchObject({
          pauseRequestedAt: MissionRunFixtures.at(2),
          pausedAt: null,
        });
        await expect(controls.take(read)).resolves.toMatchObject({
          control: 'pause',
          task: { pausedAt: MissionRunFixtures.at(3), pauseRequestedAt: null },
        });
        await expect(controls.take(read)).resolves.toBeNull();
      });
    });
  }

  private static heldResume(world: () => TaskWorld): void {
    describe('resume of a held mission', () => {
      it('tells a resume of a paused mission once and clears the pause', async () => {
        const task = await MissionRunFixtures.queued(world());
        const claimId = await MissionRunFixtures.claim(world(), task);
        const controls = world().missionRunControls;
        const read = {
          taskId: task.id,
          claimId,
          now: MissionRunFixtures.at(3),
        };
        await controls.pause({
          taskId: task.id,
          now: MissionRunFixtures.at(2),
        });
        await controls.take(read);

        const asked = await controls.resume({
          taskId: task.id,
          now: MissionRunFixtures.at(4),
        });

        expect(asked).toMatchObject({
          pausedAt: MissionRunFixtures.at(3),
          resumeRequestedAt: MissionRunFixtures.at(4),
        });
        await expect(controls.take(read)).resolves.toMatchObject({
          control: 'resume',
          task: { pausedAt: null, resumeRequestedAt: null },
        });
        await expect(controls.take(read)).resolves.toBeNull();
      });
    });
  }

  private static heldRequestsNotTold(world: () => TaskWorld): void {
    describe('requests a held mission’s bench is not told', () => {
      it('drops a pause the bench never heard when the mission is resumed', async () => {
        const task = await MissionRunFixtures.queued(world());
        const claimId = await MissionRunFixtures.claim(world(), task);
        const controls = world().missionRunControls;
        await controls.pause({
          taskId: task.id,
          now: MissionRunFixtures.at(2),
        });
        await controls.resume({
          taskId: task.id,
          now: MissionRunFixtures.at(3),
        });

        await expect(
          controls.take({
            taskId: task.id,
            claimId,
            now: MissionRunFixtures.at(4),
          }),
        ).resolves.toBeNull();
      });

      it('tells nothing to a claim that does not hold the mission', async () => {
        const task = await MissionRunFixtures.queued(world());
        await MissionRunFixtures.claim(world(), task);
        const controls = world().missionRunControls;
        await controls.pause({
          taskId: task.id,
          now: MissionRunFixtures.at(2),
        });

        await expect(
          controls.take({
            taskId: task.id,
            claimId: crypto.randomUUID(),
            now: MissionRunFixtures.at(3),
          }),
        ).resolves.toBeNull();
      });
    });
  }

  private static unheld(world: () => TaskWorld): void {
    describe('mission controls of a mission no bench holds', () => {
      it('pauses and resumes at once', async () => {
        const task = await MissionRunFixtures.queued(world());
        const controls = world().missionRunControls;

        await expect(
          controls.pause({ taskId: task.id, now: MissionRunFixtures.at(2) }),
        ).resolves.toMatchObject({
          pausedAt: MissionRunFixtures.at(2),
          pauseRequestedAt: null,
        });
        await expect(
          controls.resume({ taskId: task.id, now: MissionRunFixtures.at(3) }),
        ).resolves.toMatchObject({ pausedAt: null, resumeRequestedAt: null });
      });

      it('finds the open mission of the objective for its owner alone', async () => {
        const task = await MissionRunFixtures.queued(world());
        const controls = world().missionRunControls;
        const objectiveId = 'I_epic';

        await expect(
          controls.openForObjective({
            ownerUserId: taskIds.ada,
            objectiveId,
          }),
        ).resolves.toMatchObject({ id: task.id });
        await expect(
          controls.openForObjective({
            ownerUserId: taskIds.grace,
            objectiveId,
          }),
        ).resolves.toBeNull();
      });

      it('leaves an ended mission as it is', async () => {
        const task = await MissionRunFixtures.queued(world());
        await world().tasks.cancelQueued({
          ownerUserId: taskIds.ada,
          taskId: task.id,
          now: MissionRunFixtures.at(1),
        });
        const request = { taskId: task.id, now: MissionRunFixtures.at(2) };

        const controls = world().missionRunControls;
        await expect(controls.pause(request)).resolves.toBeNull();
        await expect(controls.resume(request)).resolves.toBeNull();
        await expect(controls.requestStop(request)).resolves.toBeNull();
      });
    });
  }

  private static stopping(world: () => TaskWorld): void {
    describe('mission controls of a mission asked to stop', () => {
      it('tells stop once, over a pending pause', async () => {
        const task = await MissionRunFixtures.queued(world());
        const claimId = await MissionRunFixtures.claim(world(), task);
        const controls = world().missionRunControls;
        const read = {
          taskId: task.id,
          claimId,
          now: MissionRunFixtures.at(5),
        };
        await controls.pause({
          taskId: task.id,
          now: MissionRunFixtures.at(2),
        });

        await controls.requestStop({
          taskId: task.id,
          now: MissionRunFixtures.at(3),
        });

        await expect(controls.take(read)).resolves.toMatchObject({
          control: 'stop',
          task: {
            stopRequestedAt: MissionRunFixtures.at(3),
            pauseRequestedAt: null,
          },
        });
        await expect(controls.take(read)).resolves.toBeNull();
      });

      it('takes no later pause or resume, and keeps the first stop time', async () => {
        const task = await MissionRunFixtures.queued(world());
        await MissionRunFixtures.claim(world(), task);
        const controls = world().missionRunControls;
        await controls.requestStop({
          taskId: task.id,
          now: MissionRunFixtures.at(2),
        });
        const request = { taskId: task.id, now: MissionRunFixtures.at(3) };

        await expect(controls.pause(request)).resolves.toBeNull();
        await expect(controls.resume(request)).resolves.toBeNull();
        await expect(controls.requestStop(request)).resolves.toMatchObject({
          stopRequestedAt: MissionRunFixtures.at(2),
        });
      });
    });
  }

  private static claiming(world: () => TaskWorld): void {
    describe('mission controls at claim', () => {
      it('tells a mission paused while queued to pause once a bench takes it', async () => {
        const task = await MissionRunFixtures.queued(world());
        const controls = world().missionRunControls;
        await controls.pause({
          taskId: task.id,
          now: MissionRunFixtures.at(0),
        });

        const claimId = await MissionRunFixtures.claim(world(), task);

        await expect(
          controls.take({
            taskId: task.id,
            claimId,
            now: MissionRunFixtures.at(2),
          }),
        ).resolves.toMatchObject({
          control: 'pause',
          task: { pausedAt: MissionRunFixtures.at(0) },
        });
      });
    });
  }
}
