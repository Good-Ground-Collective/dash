import type { TaskState } from '#src/tasks/definitions/task-states/task-states.ts';

/** What a bench is told when it renews a task's lease or reports on it. */
export interface TaskLeaseGrant {
  leaseExpiresAt: Date;
  cancelRequested: boolean;
  /** True once a credential the run draws on was taken away, so the bench stops the run. */
  credentialsRevoked: boolean;
}

/** What a bench is offered: its queued tasks it has room for, the tasks it holds, and the chats that are still open. */
export interface TaskOffers {
  /** The bench's slots. */
  capacity: number;
  /** The bench's queued tasks, oldest first, weighing together no more than its free slots. */
  offers: { taskId: string; queuedAt: Date }[];
  /** The tasks the bench claimed and has not ended, with the claim each is held under. */
  held: { taskId: string; claimId: string }[];
  /** Every chat of the bench in an open state, held or not. A bench keeping a resumable chat's folder releases it once the chat is no longer listed, because the owner closed or cancelled it. */
  chats: { taskId: string; state: TaskState }[];
}
