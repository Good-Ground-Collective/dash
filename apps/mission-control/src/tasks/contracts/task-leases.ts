/** What a bench is told when it renews a task's lease or reports on it. */
export interface TaskLeaseGrant {
  leaseExpiresAt: Date;
  /** The owner asked the task to stop, so the bench should wind it down. */
  cancelRequested: boolean;
}

/** What a bench is offered: its queued tasks it has room for, and the tasks it holds. */
export interface TaskOffers {
  /** The bench's queued tasks, oldest first, as many as it has free slots for. */
  offers: { taskId: string; queuedAt: Date }[];
  /** The tasks the bench claimed and has not ended, with the claim each is held under. */
  held: { taskId: string; claimId: string }[];
}
