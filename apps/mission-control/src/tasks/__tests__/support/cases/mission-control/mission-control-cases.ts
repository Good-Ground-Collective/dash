import { describe, expect, it } from 'vitest';

import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { Task } from '#src/tasks/contracts/task.ts';

const benchId = taskIds.deskBench;

/** What a repository keeps of a mission's controls, in each state and under each claim. */
export class MissionControlCases {
  static run(world: () => TaskWorld): void {
    MissionControlCases.unheld(world);
    MissionControlCases.held(world);
    MissionControlCases.heldResume(world);
    MissionControlCases.heldUnheard(world);
    MissionControlCases.stopping(world);
    MissionControlCases.claiming(world);
  }

  private static readonly at = (seconds: number): Date =>
    TaskFixtures.after(seconds);

  private static queued(world: TaskWorld): Promise<Task> {
    return TaskQueueing.queue(world, {
      kind: 'chat',
      queuedAt: MissionControlCases.at(0),
      mission: {
        objectiveId: 'I_epic',
        scopeKind: 'epic',
        scopeId: '12',
        settings: {
          trustedLogins: ['octocat'],
          baseBranch: 'main',
          ticketsInFlight: 1,
        },
      },
    });
  }

  private static async claim(world: TaskWorld, task: Task): Promise<string> {
    const claimed = await world.tasks.claim({
      benchId,
      taskId: task.id,
      now: MissionControlCases.at(1),
    });
    if (claimed.kind !== 'claimed') {
      throw new TypeError(`The claim came to ${claimed.kind}, not claimed.`);
    }
    return TaskQueueing.claimIdOf(claimed.task);
  }

  private static held(world: () => TaskWorld): void {
    describe('mission controls of a held mission', () => {
      it('tells a pause once and marks the mission paused', async () => {
        const task = await MissionControlCases.queued(world());
        const claimId = await MissionControlCases.claim(world(), task);
        const controls = world().missionControls;
        const asked = await controls.pause({
          taskId: task.id,
          now: MissionControlCases.at(2),
        });
        const read = {
          taskId: task.id,
          claimId,
          now: MissionControlCases.at(3),
        };

        expect(asked).toMatchObject({
          pauseRequestedAt: MissionControlCases.at(2),
          pausedAt: null,
        });
        await expect(controls.take(read)).resolves.toMatchObject({
          control: 'pause',
          task: { pausedAt: MissionControlCases.at(3), pauseRequestedAt: null },
        });
        await expect(controls.take(read)).resolves.toBeNull();
      });
    });
  }

  private static heldResume(world: () => TaskWorld): void {
    describe('resume of a held mission', () => {
      it('tells a resume of a paused mission once and clears the pause', async () => {
        const task = await MissionControlCases.queued(world());
        const claimId = await MissionControlCases.claim(world(), task);
        const controls = world().missionControls;
        const read = {
          taskId: task.id,
          claimId,
          now: MissionControlCases.at(3),
        };
        await controls.pause({
          taskId: task.id,
          now: MissionControlCases.at(2),
        });
        await controls.take(read);

        const asked = await controls.resume({
          taskId: task.id,
          now: MissionControlCases.at(4),
        });

        expect(asked).toMatchObject({
          pausedAt: MissionControlCases.at(3),
          resumeRequestedAt: MissionControlCases.at(4),
        });
        await expect(controls.take(read)).resolves.toMatchObject({
          control: 'resume',
          task: { pausedAt: null, resumeRequestedAt: null },
        });
        await expect(controls.take(read)).resolves.toBeNull();
      });
    });
  }

  private static heldUnheard(world: () => TaskWorld): void {
    describe('requests a held mission’s bench is not told', () => {
      it('drops a pause the bench never heard when the mission is resumed', async () => {
        const task = await MissionControlCases.queued(world());
        const claimId = await MissionControlCases.claim(world(), task);
        const controls = world().missionControls;
        await controls.pause({
          taskId: task.id,
          now: MissionControlCases.at(2),
        });
        await controls.resume({
          taskId: task.id,
          now: MissionControlCases.at(3),
        });

        await expect(
          controls.take({
            taskId: task.id,
            claimId,
            now: MissionControlCases.at(4),
          }),
        ).resolves.toBeNull();
      });

      it('tells nothing to a claim that does not hold the mission', async () => {
        const task = await MissionControlCases.queued(world());
        await MissionControlCases.claim(world(), task);
        const controls = world().missionControls;
        await controls.pause({
          taskId: task.id,
          now: MissionControlCases.at(2),
        });

        await expect(
          controls.take({
            taskId: task.id,
            claimId: crypto.randomUUID(),
            now: MissionControlCases.at(3),
          }),
        ).resolves.toBeNull();
      });
    });
  }

  private static unheld(world: () => TaskWorld): void {
    describe('mission controls of a mission no bench holds', () => {
      it('pauses and resumes at once', async () => {
        const task = await MissionControlCases.queued(world());
        const controls = world().missionControls;

        await expect(
          controls.pause({ taskId: task.id, now: MissionControlCases.at(2) }),
        ).resolves.toMatchObject({
          pausedAt: MissionControlCases.at(2),
          pauseRequestedAt: null,
        });
        await expect(
          controls.resume({ taskId: task.id, now: MissionControlCases.at(3) }),
        ).resolves.toMatchObject({ pausedAt: null, resumeRequestedAt: null });
      });

      it('finds the open mission of the objective for its owner alone', async () => {
        const task = await MissionControlCases.queued(world());
        const controls = world().missionControls;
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
        const task = await MissionControlCases.queued(world());
        await world().tasks.cancelQueued({
          ownerUserId: taskIds.ada,
          taskId: task.id,
          now: MissionControlCases.at(1),
        });
        const request = { taskId: task.id, now: MissionControlCases.at(2) };

        const controls = world().missionControls;
        await expect(controls.pause(request)).resolves.toBeNull();
        await expect(controls.resume(request)).resolves.toBeNull();
        await expect(controls.requestStop(request)).resolves.toBeNull();
      });
    });
  }

  private static stopping(world: () => TaskWorld): void {
    describe('mission controls of a mission asked to stop', () => {
      it('tells stop once, over a pending pause', async () => {
        const task = await MissionControlCases.queued(world());
        const claimId = await MissionControlCases.claim(world(), task);
        const controls = world().missionControls;
        const read = {
          taskId: task.id,
          claimId,
          now: MissionControlCases.at(5),
        };
        await controls.pause({
          taskId: task.id,
          now: MissionControlCases.at(2),
        });

        await controls.requestStop({
          taskId: task.id,
          now: MissionControlCases.at(3),
        });

        await expect(controls.take(read)).resolves.toMatchObject({
          control: 'stop',
          task: {
            stopRequestedAt: MissionControlCases.at(3),
            pauseRequestedAt: null,
          },
        });
        await expect(controls.take(read)).resolves.toBeNull();
      });

      it('takes no later pause or resume, and keeps the first stop time', async () => {
        const task = await MissionControlCases.queued(world());
        await MissionControlCases.claim(world(), task);
        const controls = world().missionControls;
        await controls.requestStop({
          taskId: task.id,
          now: MissionControlCases.at(2),
        });
        const request = { taskId: task.id, now: MissionControlCases.at(3) };

        await expect(controls.pause(request)).resolves.toBeNull();
        await expect(controls.resume(request)).resolves.toBeNull();
        await expect(controls.requestStop(request)).resolves.toMatchObject({
          stopRequestedAt: MissionControlCases.at(2),
        });
      });
    });
  }

  private static claiming(world: () => TaskWorld): void {
    describe('mission controls at claim', () => {
      it('tells a mission paused while queued to pause once a bench takes it', async () => {
        const task = await MissionControlCases.queued(world());
        const controls = world().missionControls;
        await controls.pause({
          taskId: task.id,
          now: MissionControlCases.at(0),
        });

        const claimId = await MissionControlCases.claim(world(), task);

        await expect(
          controls.take({
            taskId: task.id,
            claimId,
            now: MissionControlCases.at(2),
          }),
        ).resolves.toMatchObject({
          control: 'pause',
          task: { pausedAt: MissionControlCases.at(0) },
        });
      });
    });
  }
}
