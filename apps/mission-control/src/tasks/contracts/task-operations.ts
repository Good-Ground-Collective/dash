import type { Task } from '#src/tasks/contracts/task.ts';
import type {
  TaskFailureReason,
  TaskOutcome,
  TaskState,
} from '#src/tasks/definitions/task-states/task-states.ts';

/** What a bench's claim on a task came to. */
export type TaskClaimResult =
  | { kind: 'claimed'; task: Task }
  | { kind: 'bench_full' }
  | { kind: 'unavailable' };

/** What a bench's renewal or update under a claim came to: the task as it still stands held, or that the claim is no longer the task's. */
export type TaskLeaseResult =
  { kind: 'held'; task: Task } | { kind: 'lease_lost' };

/** What a bench's finish under a claim came to: the task as it ended, or that the claim is no longer the task's. */
export type TaskFinishResult =
  { kind: 'ended'; task: Task } | { kind: 'lease_lost' };

export interface TaskUpdateProps {
  taskId: string;
  claimId: string;
  state: Extract<TaskState, 'running' | 'waiting_on_you'>;
  sessionId?: string;
  questionId?: string;
  seq?: number;
  now: Date;
}

export interface TaskFinishProps {
  taskId: string;
  claimId: string;
  outcome: TaskOutcome;
  failure?: { code: string; message: string };
  artifact?: { id: string; version: number };
  answer?: string;
  costUsd?: number;
  numTurns?: number;
  now: Date;
}

export interface TaskSweepFailureProps {
  taskId: string;
  reason: TaskFailureReason;
  state: Extract<TaskState, 'failed' | 'cancelled'>;
  /** Fails the task only while its lease still ends before this moment, so a bench that renewed after the sweep read it is left alone. */
  leaseExpiredBefore?: Date;
  /** Fails the task only while it started before this moment. */
  startedBefore?: Date;
  now: Date;
}

export interface TaskCancelProps {
  ownerUserId: string;
  taskId: string;
  now: Date;
}
