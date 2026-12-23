import type { Task } from '#src/tasks/contracts/task.ts';
import type {
  TaskClaimProps,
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
