import type { Task } from '#src/tasks/contracts/task.ts';
import type {
  TaskOutcome,
  TaskState,
} from '#src/tasks/definitions/task-states/task-states.ts';

/** What a bench's claim on a task came to. */
export type TaskClaimResult =
  | { kind: 'claimed'; task: Task }
  | { kind: 'bench_full' }
  | { kind: 'unavailable' };

/** What a bench's call under a claim came to: the task as it now stands, or that the claim is no longer the task's. */
export type TaskLeaseResult =
  { kind: 'held'; task: Task } | { kind: 'lease_lost' };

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
  reason: string;
  state: Extract<TaskState, 'failed' | 'cancelled'>;
  now: Date;
}
