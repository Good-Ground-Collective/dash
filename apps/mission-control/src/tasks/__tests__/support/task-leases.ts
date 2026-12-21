import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskSweepFailureProps } from '#src/tasks/contracts/task-operations.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { heldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';

/** The lease rules the in-memory tasks apply as the database does. */
export class TaskLeases {
  static isHeld(task: Task): boolean {
    return heldTaskStates.some((state) => state === task.state);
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
