import { randomUUID } from 'node:crypto';

import type { Task } from '#src/tasks/contracts/task.ts';
import type {
  TaskClaimProps,
  TaskFinishProps,
  TaskSweepFailureProps,
} from '#src/tasks/contracts/task-operations.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import {
  heldTaskStates,
  unheldTaskStates,
} from '#src/tasks/definitions/task-states/task-states.ts';

/** The lease rules the in-memory tasks apply as the database does. */
export class TaskLeases {
  static isHeld(task: Task): boolean {
    return heldTaskStates.some((state) => state === task.state);
  }

  /** Whether the owner may cancel the task at once, because no bench holds it. */
  static isUnheldAndOpen(task: Task): boolean {
    return unheldTaskStates.some((state) => state === task.state);
  }

  /** Whether the bench may claim the task: it is queued for that bench, and is not a chat or an agent task for a bench that does not run them. */
  static isClaimableBy(
    task: Task,
    claim: Pick<TaskClaimProps, 'benchId' | 'chat' | 'agents'>,
  ): boolean {
    return (
      task.state === 'queued' &&
      task.benchId === claim.benchId &&
      !(claim.chat === false && task.kind === 'chat') &&
      !(claim.agents === false && task.agentId !== null)
    );
  }

  static leaseEnd(now: Date): Date {
    return new Date(now.getTime() + taskLimits.leaseTtlMs);
  }

  /** Puts the task under a new claim. */
  static start(
    task: Task,
    claim: { claudeTokenId: string | null; now: Date },
  ): void {
    task.state = 'running';
    task.claudeTokenId = claim.claudeTokenId;
    task.claimId = randomUUID();
    task.claimedAt = claim.now;
    task.startedAt = claim.now;
    task.lastProgressAt = claim.now;
    task.leaseExpiresAt = TaskLeases.leaseEnd(claim.now);
  }

  /** Ends a held task as the bench reported. */
  static end(task: Task, finish: TaskFinishProps): void {
    const failed = finish.outcome === 'failed';
    task.state = finish.outcome;
    task.endedAt = finish.now;
    task.failureReason = failed
      ? (finish.failure?.code ?? 'runner_error')
      : null;
    task.failureMessage = failed ? (finish.failure?.message ?? null) : null;
    task.resultArtifactId = finish.artifact?.id ?? null;
    task.resultArtifactVersion = finish.artifact?.version ?? null;
    task.answer = finish.answer ?? null;
    task.costUsd = finish.costUsd ?? null;
    task.numTurns = finish.numTurns ?? null;
    task.sessionId = finish.sessionId ?? task.sessionId;
    task.questionId = null;
    task.leaseExpiresAt = null;
  }

  /** Whether the task's lease now ends later than the sweep saw, so the bench renewed it since. */
  static leaseRenewedSince(
    task: Task,
    guard: Pick<TaskSweepFailureProps, 'leaseExpiredBefore'>,
  ): boolean {
    return (
      guard.leaseExpiredBefore !== undefined &&
      !(
        task.leaseExpiresAt !== null &&
        task.leaseExpiresAt < guard.leaseExpiredBefore
      )
    );
  }
}
