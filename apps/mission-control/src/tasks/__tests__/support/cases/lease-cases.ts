import { expect, it } from 'vitest';

import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const strangerClaim = '00000000-0000-4000-8000-00000000ffff';

/** What a bench may do with a task while it holds the claim, and what it may not once the claim is not its own. */
export class LeaseCases {
  static define(world: () => TaskWorld): void {
    LeaseCases.renewsLease(world);
    LeaseCases.refusesStrangerClaim(world);
    LeaseCases.refusesForeignBench(world);
    LeaseCases.appliesUpdate(world);
    LeaseCases.ignoresOldSequence(world);
    LeaseCases.finishesOnce(world);
    LeaseCases.finishesConcurrentlyOnce(world);
    LeaseCases.recordsFailure(world);
  }

  private static renewsLease(world: () => TaskWorld): void {
    it('renews the lease of a task held under the claim', async () => {
      const task = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });

      const result = await world().tasks.renew({
        workspaceId: foundingWorkspaceId,
        taskId: task.id,
        claimId: TaskQueueing.claimIdOf(task),
        now: TaskFixtures.after(90),
      });

      expect(result.kind).toBe('held');
      if (result.kind === 'held') {
        expect(result.task.leaseExpiresAt).toEqual(TaskFixtures.after(210));
      }
    });
  }

  private static refusesStrangerClaim(world: () => TaskWorld): void {
    it('reports the lease lost and changes nothing when the claim id differs', async () => {
      const task = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });

      const results = [
        await world().tasks.renew({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
          claimId: strangerClaim,
          now: TaskFixtures.after(90),
        }),
        await world().tasks.applyUpdate({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
          claimId: strangerClaim,
          state: 'waiting_on_you',
          questionId: 'question-1',
          seq: 1,
          now: TaskFixtures.after(90),
        }),
        await world().tasks.finish({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
          taskId: task.id,
          claimId: strangerClaim,
          outcome: 'done',
          answer: 'Not mine',
          now: TaskFixtures.after(90),
        }),
      ];

      expect(results).toEqual([
        { kind: 'lease_lost' },
        { kind: 'lease_lost' },
        { kind: 'lease_lost' },
      ]);
      expect(
        await world().tasks.find({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
        }),
      ).toEqual(task);
    });
  }

  private static appliesUpdate(world: () => TaskWorld): void {
    it('records the state, session and question of an update and renews the lease', async () => {
      const task = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });

      const waiting = await world().tasks.applyUpdate({
        workspaceId: foundingWorkspaceId,
        taskId: task.id,
        claimId: TaskQueueing.claimIdOf(task),
        state: 'waiting_on_you',
        sessionId: 'session-1',
        questionId: 'question-1',
        seq: 1,
        now: TaskFixtures.after(30),
      });
      expect(waiting.kind === 'held' && waiting.task).toMatchObject({
        state: 'waiting_on_you',
        sessionId: 'session-1',
        questionId: 'question-1',
        lastSeq: 1,
        leaseExpiresAt: TaskFixtures.after(150),
      });

      const running = await world().tasks.applyUpdate({
        workspaceId: foundingWorkspaceId,
        taskId: task.id,
        claimId: TaskQueueing.claimIdOf(task),
        state: 'running',
        seq: 2,
        now: TaskFixtures.after(60),
      });
      expect(running.kind === 'held' && running.task).toMatchObject({
        state: 'running',
        sessionId: 'session-1',
        questionId: null,
        lastSeq: 2,
      });
    });
  }

  private static ignoresOldSequence(world: () => TaskWorld): void {
    it('ignores an update whose sequence is not newer than the last seen', async () => {
      const task = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });
      const claimId = TaskQueueing.claimIdOf(task);
      await world().tasks.applyUpdate({
        workspaceId: foundingWorkspaceId,
        taskId: task.id,
        claimId,
        state: 'waiting_on_you',
        questionId: 'question-1',
        seq: 5,
        now: TaskFixtures.after(30),
      });

      for (const seq of [5, 4]) {
        const result = await world().tasks.applyUpdate({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
          claimId,
          state: 'running',
          seq,
          now: TaskFixtures.after(60),
        });
        expect(result.kind === 'held' && result.task).toMatchObject({
          state: 'waiting_on_you',
          questionId: 'question-1',
          lastSeq: 5,
          leaseExpiresAt: TaskFixtures.after(150),
        });
      }
    });
  }

  private static refusesForeignBench(world: () => TaskWorld): void {
    it('ends nothing for a bench that is not the task’s, even under the right claim id', async () => {
      const task = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });

      const result = await world().tasks.finish({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.spareBench,
        taskId: task.id,
        claimId: TaskQueueing.claimIdOf(task),
        outcome: 'done',
        answer: 'Not mine',
        now: TaskFixtures.after(90),
      });

      expect(result).toEqual({ kind: 'lease_lost' });
      expect(
        await world().tasks.find({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
        }),
      ).toEqual(task);
    });
  }

  private static finishesOnce(world: () => TaskWorld): void {
    it('ends the task with its result, and ending it again under the same claim changes nothing', async () => {
      const task = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });
      const claimId = TaskQueueing.claimIdOf(task);

      const first = await world().tasks.finish({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: task.id,
        claimId,
        outcome: 'done',
        artifact: { id: 'artifact-1', version: 2 },
        answer: 'Use a row queue.',
        costUsd: 0.42,
        numTurns: 7,
        now: TaskFixtures.after(600),
      });
      expect(first.kind === 'ended' && first.task).toMatchObject({
        state: 'done',
        endedAt: TaskFixtures.after(600),
        resultArtifactId: 'artifact-1',
        resultArtifactVersion: 2,
        answer: 'Use a row queue.',
        costUsd: 0.42,
        numTurns: 7,
        leaseExpiresAt: null,
      });

      const again = await world().tasks.finish({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: task.id,
        claimId,
        outcome: 'failed',
        failure: { code: 'late', message: 'Too late' },
        now: TaskFixtures.after(700),
      });
      expect(first).toMatchObject({ transitioned: true });
      expect(again).toEqual({ ...first, transitioned: false });
      const renewed = await world().tasks.renew({
        workspaceId: foundingWorkspaceId,
        taskId: task.id,
        claimId,
        now: TaskFixtures.after(701),
      });
      expect(renewed).toEqual({ kind: 'lease_lost' });
    });
  }

  private static finishesConcurrentlyOnce(world: () => TaskWorld): void {
    it('moves the task out of its held state for exactly one of two concurrent finishes', async () => {
      const task = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });
      const ending = {
        benchId: taskIds.deskBench,
        taskId: task.id,
        claimId: TaskQueueing.claimIdOf(task),
        outcome: 'done',
        answer: 'Use a row queue.',
        now: TaskFixtures.after(600),
      } as const;

      const results = await Promise.all([
        world().tasks.finish({ workspaceId: foundingWorkspaceId, ...ending }),
        world().tasks.finish({ workspaceId: foundingWorkspaceId, ...ending }),
      ]);

      expect(results.map((result) => result.kind)).toEqual(['ended', 'ended']);
      expect(
        results.filter((r) => r.kind === 'ended' && r.transitioned),
      ).toHaveLength(1);
    });
  }

  private static recordsFailure(world: () => TaskWorld): void {
    it('records the failure the bench sent, or a runner error when it sent none', async () => {
      const sent = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(0),
      });
      const silent = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(1),
      });

      const withFailure = await world().tasks.finish({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: sent.id,
        claimId: TaskQueueing.claimIdOf(sent),
        outcome: 'failed',
        failure: { code: 'no_clone', message: 'No clone of example/widgets' },
        now: TaskFixtures.after(10),
      });
      const withoutFailure = await world().tasks.finish({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: silent.id,
        claimId: TaskQueueing.claimIdOf(silent),
        outcome: 'failed',
        now: TaskFixtures.after(11),
      });

      expect(withFailure.kind === 'ended' && withFailure.task).toMatchObject({
        state: 'failed',
        failureReason: 'no_clone',
        failureMessage: 'No clone of example/widgets',
      });
      expect(
        withoutFailure.kind === 'ended' && withoutFailure.task,
      ).toMatchObject({ state: 'failed', failureReason: 'runner_error' });
    });
  }
}
