import { expect, it } from 'vitest';

import { MarkedRun } from '#src/tasks/__tests__/support/cases/revoked-runs/marked-run.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { TaskFailureReason } from '#src/tasks/definitions/task-states/task-states.ts';

const lapsedAt = TaskFixtures.after(600);

/** What the sweep's writes do to a marked run. */
export class RevokedRunSweepCases {
  static define(world: () => TaskWorld): void {
    RevokedRunSweepCases.chats(world);
    RevokedRunSweepCases.research(world);
  }

  private static swept(
    world: TaskWorld,
    taskId: string,
    reason: TaskFailureReason,
  ) {
    return world.tasks.failBySweep({
      taskId,
      reason,
      state: 'failed',
      now: lapsedAt,
    });
  }

  private static chats(world: () => TaskWorld): void {
    it.each(['bench_lost', 'time_limit', 'silence_limit'] as const)(
      'never ends a held marked chat as %s, so no bench can claim it while the lease lives',
      async (reason) => {
        const run = await MarkedRun.of(world(), 'chat');

        await expect(
          RevokedRunSweepCases.swept(world(), run.task.id, reason),
        ).resolves.toBeNull();

        await expect(
          world().chatTasks.releaseLapsed({
            taskId: run.task.id,
            leaseExpiredBefore: TaskFixtures.after(60),
            now: TaskFixtures.after(60),
          }),
        ).resolves.toBeNull();
        await expect(run.stored()).resolves.toMatchObject({
          state: 'running',
        });
      },
    );

    it.each(['chat', 'mission'] as const)(
      'makes a lapsed marked %s resumable, not lost',
      async (kind) => {
        const run = await MarkedRun.of(world(), kind);

        await expect(
          world().chatTasks.releaseLapsed({
            taskId: run.task.id,
            leaseExpiredBefore: lapsedAt,
            now: lapsedAt,
          }),
        ).resolves.toMatchObject({
          state: 'resumable',
          claimId: null,
          failureReason: 'credentials_revoked',
        });
      },
    );

    it('cancels a lapsed marked chat its owner asked to cancel', async () => {
      const run = await MarkedRun.of(world(), 'chat');
      await run.askToCancel();

      await expect(
        world().chatTasks.releaseLapsed({
          taskId: run.task.id,
          leaseExpiredBefore: lapsedAt,
          now: lapsedAt,
        }),
      ).resolves.toMatchObject({ state: 'cancelled', failureReason: null });
    });

    it('still fails a marked chat whose bench was removed', async () => {
      const run = await MarkedRun.of(world(), 'chat');
      await world().removeBench(taskIds.deskBench);

      await expect(
        RevokedRunSweepCases.swept(world(), run.task.id, 'bench_removed'),
      ).resolves.toMatchObject({
        state: 'failed',
        failureReason: 'bench_removed',
      });
    });
  }

  private static research(world: () => TaskWorld): void {
    it.each(['bench_lost', 'time_limit'] as const)(
      'fails a marked research task as credentials_revoked, not %s',
      async (reason) => {
        const run = await MarkedRun.of(world(), 'research');

        await expect(
          RevokedRunSweepCases.swept(world(), run.task.id, reason),
        ).resolves.toMatchObject({
          state: 'failed',
          failureReason: 'credentials_revoked',
        });
      },
    );

    it.each([
      { revoked: true, failureReason: 'credentials_revoked' },
      { revoked: false, failureReason: 'bench_lost' },
    ])(
      'cancels a marked research task asked to cancel, recording $failureReason',
      async ({ revoked, failureReason }) => {
        const run = await MarkedRun.of(world(), 'research');
        await run.askToCancel(revoked);

        await expect(
          RevokedRunSweepCases.swept(world(), run.task.id, 'bench_lost'),
        ).resolves.toMatchObject({ state: 'cancelled', failureReason });
      },
    );
  }
}
