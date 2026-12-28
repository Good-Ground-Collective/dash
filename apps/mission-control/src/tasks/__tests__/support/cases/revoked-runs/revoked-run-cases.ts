import { expect, it } from 'vitest';

import { MarkedRun } from '#src/tasks/__tests__/support/cases/revoked-runs/marked-run.ts';
import { RevokedRunGaveUpCases } from '#src/tasks/__tests__/support/cases/revoked-runs/revoked-run-gave-up-cases.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const leaseEnd = TaskFixtures.after(taskLimits.leaseTtlMs / 1000);
const released = {
  state: 'resumable',
  claimId: null,
  leaseExpiresAt: null,
  sessionId: 'session-1',
  failureReason: 'credentials_revoked',
};

/** How a marked run keeps its lease and ends when its bench reports. */
export class RevokedRunCases {
  static define(world: () => TaskWorld): void {
    RevokedRunCases.leases(world);
    RevokedRunCases.releasedChats(world);
    RevokedRunCases.standingChatEndings(world);
    RevokedRunCases.research(world);
    RevokedRunCases.askedToEnd(world);
    RevokedRunGaveUpCases.define(world);
    RevokedRunCases.requeued(world);
  }

  private static leases(world: () => TaskWorld): void {
    it('never extends the lease of a marked task, however often its bench calls', async () => {
      const run = await MarkedRun.of(world(), 'chat');

      await world().tasks.renew({
        workspaceId: foundingWorkspaceId,
        taskId: run.task.id,
        claimId: run.claimId,
        now: TaskFixtures.after(30),
      });
      const updated = await world().tasks.applyUpdate({
        workspaceId: foundingWorkspaceId,
        taskId: run.task.id,
        claimId: run.claimId,
        state: 'running',
        now: TaskFixtures.after(60),
      });

      expect(updated).toMatchObject({
        kind: 'held',
        task: {
          leaseExpiresAt: leaseEnd,
          credentialsRevokedAt: TaskFixtures.after(10),
        },
      });
    });
  }

  private static releasedChats(world: () => TaskWorld): void {
    it.each(['chat', 'mission'] as const)(
      'releases a marked %s reported resumable, keeping its session',
      async (kind) => {
        const run = await MarkedRun.of(world(), kind);

        await run.reportResumable();

        await expect(run.stored()).resolves.toMatchObject(released);
      },
    );

    it.each([
      { outcome: 'cancelled' as const },
      {
        outcome: 'failed' as const,
        failure: { code: 'credentials_revoked', message: 'Stopped.' },
      },
    ])(
      'releases a marked chat finished $outcome, and finds no claim on a repeat',
      async (ending) => {
        const run = await MarkedRun.of(world(), 'chat');

        await run.finish({ ...ending, sessionId: 'session-1' });

        await expect(run.stored()).resolves.toMatchObject(released);
        await expect(run.finish(ending)).resolves.toEqual({
          kind: 'lease_lost',
        });
      },
    );

    it('takes effect of a pause the released mission never heard', async () => {
      const run = await MarkedRun.of(world(), 'mission');
      await world().missionRunControls.pause({
        workspaceId: foundingWorkspaceId,
        taskId: run.task.id,
        now: TaskFixtures.after(15),
      });

      await run.finish({ outcome: 'cancelled' });

      await expect(run.stored()).resolves.toMatchObject({
        state: 'resumable',
        pausedAt: TaskFixtures.after(20),
        pauseRequestedAt: null,
      });
    });
  }

  private static standingChatEndings(world: () => TaskWorld): void {
    it.each([
      { outcome: 'done' as const, failureReason: null },
      {
        outcome: 'failed' as const,
        failure: { code: 'runner_error', message: 'It broke.' },
        failureReason: 'runner_error',
      },
    ])(
      'keeps a marked chat $outcome as its bench reported it',
      async ({ failureReason, ...ending }) => {
        const run = await MarkedRun.of(world(), 'chat');

        await run.finish(ending);

        await expect(run.stored()).resolves.toMatchObject({
          state: ending.outcome,
          failureReason,
        });
      },
    );
  }

  private static research(world: () => TaskWorld): void {
    it.each([
      { outcome: 'cancelled' as const },
      {
        outcome: 'failed' as const,
        failure: { code: 'runner_error', message: 'It broke.' },
      },
    ])(
      'fails a marked research task finished $outcome as credentials_revoked',
      async (ending) => {
        const run = await MarkedRun.of(world(), 'research');

        await run.finish(ending);

        await expect(run.stored()).resolves.toMatchObject({
          state: 'failed',
          failureReason: 'credentials_revoked',
          failureMessage: null,
        });
      },
    );

    it('keeps a marked research task done with its answer', async () => {
      const run = await MarkedRun.of(world(), 'research');

      await run.finish({ outcome: 'done' });

      await expect(run.stored()).resolves.toMatchObject({
        state: 'done',
        failureReason: null,
      });
    });
  }

  private static askedToEnd(world: () => TaskWorld): void {
    it.each(['research', 'chat', 'mission'] as const)(
      'cancels a marked %s whose owner had asked, without recording the revocation',
      async (kind) => {
        const run = await MarkedRun.of(world(), kind);
        await run.askToCancel();

        await run.finish({ outcome: 'cancelled' });

        await expect(run.stored()).resolves.toMatchObject({
          state: 'cancelled',
          failureReason: null,
        });
      },
    );

    it('cancels a marked mission asked to stop, even when reported resumable', async () => {
      const run = await MarkedRun.of(world(), 'mission');
      await world().missionRunControls.requestStop({
        workspaceId: foundingWorkspaceId,
        taskId: run.task.id,
        now: TaskFixtures.after(15),
      });

      await run.reportResumable();

      await expect(run.stored()).resolves.toMatchObject({
        state: 'cancelled',
        failureReason: null,
      });
    });

    it('keeps credentials_revoked on a task cancelled because its starter left', async () => {
      const run = await MarkedRun.of(world(), 'chat');
      await run.askToCancel(true);

      await run.reportResumable();

      await expect(run.stored()).resolves.toMatchObject({
        state: 'cancelled',
        failureReason: 'credentials_revoked',
      });
    });
  }

  private static requeued(world: () => TaskWorld): void {
    it('clears the mark and reason when the chat is queued and claimed again', async () => {
      const run = await MarkedRun.of(world(), 'chat');
      await run.reportResumable();

      await world().chatTasks.resume({
        workspaceId: foundingWorkspaceId,
        taskId: run.task.id,
      });

      const cleared = { credentialsRevokedAt: null, failureReason: null };
      await expect(run.stored()).resolves.toMatchObject(cleared);
      await expect(
        world().tasks.claim({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
          taskId: run.task.id,
          now: TaskFixtures.after(30),
        }),
      ).resolves.toMatchObject({ kind: 'claimed', task: cleared });
    });

    it('records nothing when a person cancels a released chat, and nothing on one closed as idle', async () => {
      const cancelled = await MarkedRun.of(world(), 'chat');
      await cancelled.reportResumable();
      const closed = await MarkedRun.of(world(), 'chat');
      await closed.reportResumable();

      await world().tasks.cancelQueued({
        workspaceId: foundingWorkspaceId,
        taskId: cancelled.task.id,
        now: TaskFixtures.after(30),
      });
      await world().chatTasks.closeIdle({
        taskId: closed.task.id,
        resumableBefore: TaskFixtures.after(40),
        now: TaskFixtures.after(40),
      });

      await expect(cancelled.stored()).resolves.toMatchObject({
        state: 'cancelled',
        failureReason: null,
      });
      await expect(closed.stored()).resolves.toMatchObject({
        state: 'done',
        failureReason: null,
        credentialsRevokedAt: null,
      });
    });
  }
}
