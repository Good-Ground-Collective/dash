import type { TaskState } from '#src/tasks/definitions/task-states/task-states.ts';

/** What a bench is told when it renews a task's lease or reports on it. */
export interface TaskLeaseGrant {
  leaseExpiresAt: Date;
  cancelRequested: boolean;
}

/** What a bench is offered: its queued tasks it has room for, the tasks it holds, and the chats that are still open. */
export interface TaskOffers {
  /** The bench's queued tasks, oldest first, as many as it has free slots for. */
  offers: { taskId: string; queuedAt: Date }[];
  /** The tasks the bench claimed and has not ended, with the claim each is held under. */
  held: { taskId: string; claimId: string }[];
  /** Every chat of the bench that has not ended, so in an open state, so a bench that keeps a `resumable` chat's folder learns the owner closed or cancelled it when the chat is no longer listed. */
  chats: { taskId: string; state: TaskState }[];
}
