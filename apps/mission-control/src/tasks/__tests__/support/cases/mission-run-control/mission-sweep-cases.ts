import { describe, expect, it } from 'vitest';

import type { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const lapse = taskLimits.leaseTtlMs + 1000;

/** A mission on Ada's desk bench, which reports its session and then goes quiet. */
class QuietMissions {
  static async quiet(services: TaskServicesWorld) {
    const { task, claimId } = await services.missionClaimed();
    await services.benchQueue.update({
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      taskId: task.id,
      claimId,
      state: 'running',
      sessionId: 'session-1',
    });
    return { task, claimId };
  }

  static sweep(services: TaskServicesWorld) {
    return services.sweep.run({ now: services.clock.now() });
  }

  static async pause(
    services: TaskServicesWorld,
    mission: { taskId: string; claimId: string },
  ) {
    await QuietMissions.askToPause(services, mission.taskId);
    await services.world.missionRunControls.take({
      workspaceId: foundingWorkspaceId,
      ...mission,
      now: services.clock.now(),
    });
  }

  /** The owner asks for a pause, which the bench does not take. */
  static askToPause(services: TaskServicesWorld, taskId: string) {
    return services.world.missionRunControls.pause({
      workspaceId: foundingWorkspaceId,
      taskId,
      now: services.clock.now(),
    });
  }
}

/** What the sweep does with a mission, where a plain chat would end. */
export class MissionSweepCases {
  static run(services: () => TaskServicesWorld): void {
    MissionSweepCases.lapses(services);
    MissionSweepCases.pauses(services);
    MissionSweepCases.limits(services);
  }

  private static lapses(services: () => TaskServicesWorld): void {
    describe('EndingTaskSweep lapsed missions', () => {
      it('queues a lapsed mission again with its session, and counts no ending', async () => {
        const { task } = await QuietMissions.quiet(services());
        const heardBefore = services().heard.changes.length;
        services().clock.advance(lapse);

        expect(await QuietMissions.sweep(services())).toBe(0);

        expect(await services().stored(task.id)).toMatchObject({
          state: 'queued',
          sessionId: 'session-1',
          claimId: null,
          failureReason: null,
        });
        expect(
          services()
            .heard.changes.slice(heardBefore)
            .map(({ state }) => state),
        ).toEqual(['resumable', 'queued']);
      });

      it('cancels a mission asked to stop', async () => {
        const { task } = await QuietMissions.quiet(services());
        await services().world.missionRunControls.requestStop({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
          now: services().clock.now(),
        });
        services().clock.advance(lapse);

        expect(await QuietMissions.sweep(services())).toBe(1);

        expect(await services().stored(task.id)).toMatchObject({
          state: 'cancelled',
        });
        expect(services().heard.endings).toEqual([
          { taskId: task.id, state: 'cancelled' },
        ]);
      });

      it('fails a plain chat whose lease lapsed as bench_lost', async () => {
        const { task } = await services().chatClaimed();
        services().clock.advance(lapse);

        await QuietMissions.sweep(services());

        expect(await services().stored(task.id)).toMatchObject({
          state: 'failed',
          failureReason: 'bench_lost',
        });
      });
    });
  }

  private static pauses(services: () => TaskServicesWorld): void {
    describe('EndingTaskSweep lapsed paused missions', () => {
      it('keeps a paused mission resumable', async () => {
        const { task, claimId } = await QuietMissions.quiet(services());
        await QuietMissions.pause(services(), { taskId: task.id, claimId });
        services().clock.advance(lapse);

        await QuietMissions.sweep(services());

        expect(await services().stored(task.id)).toMatchObject({
          state: 'resumable',
          sessionId: 'session-1',
          claimId: null,
        });
      });

      it('keeps a mission resumable whose pause its bench never took', async () => {
        const { task } = await QuietMissions.quiet(services());
        await QuietMissions.askToPause(services(), task.id);
        services().clock.advance(lapse);
        const releasedAt = services().clock.now();

        await QuietMissions.sweep(services());
        await QuietMissions.sweep(services());

        expect(await services().stored(task.id)).toMatchObject({
          state: 'resumable',
          pausedAt: releasedAt,
          pauseRequestedAt: null,
        });
      });
    });
  }

  private static limits(services: () => TaskServicesWorld): void {
    describe('EndingTaskSweep limits on missions', () => {
      it('keeps a paused mission resumable past the seven days a chat gets', async () => {
        const { task, claimId } = await QuietMissions.quiet(services());
        await QuietMissions.pause(services(), { taskId: task.id, claimId });
        services().clock.advance(lapse);
        await QuietMissions.sweep(services());
        services().clock.advance(taskLimits.chatResumableMs + 1000);

        expect(await QuietMissions.sweep(services())).toBe(0);
        expect(await services().stored(task.id)).toMatchObject({
          state: 'resumable',
        });
      });

      it('leaves a mission running past the task time limit', async () => {
        const { task, claimId } = await QuietMissions.quiet(services());
        const steps = Math.ceil(
          (taskLimits.taskTimeLimitMs + taskLimits.leaseTtlMs) /
            taskLimits.leaseRenewMs,
        );
        for (let step = 0; step <= steps; step += 1) {
          services().clock.advance(taskLimits.leaseRenewMs);
          await services().benchQueue.renew({
            workspaceId: foundingWorkspaceId,
            benchId: taskIds.deskBench,
            taskId: task.id,
            claimId,
          });
        }

        expect(await QuietMissions.sweep(services())).toBe(0);
        expect(await services().stored(task.id)).toMatchObject({
          state: 'running',
        });
      });
    });
  }
}
