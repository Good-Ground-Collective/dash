import type { Task } from '#src/tasks/contracts/task.ts';
import type {
  TaskFailureReason,
  TaskOutcome,
  TaskState,
} from '#src/tasks/definitions/task-states/task-states.ts';

/** What a bench asks for when it claims a task. A chat is refused when `chat` is `false`, as for a bench that does not run chats, an agent task when `agents` is `false`, and a task with no agent when `personal` is `false`. A mission that runs on the host is refused unless `os` is a Mac's. */
export interface TaskClaimProps {
  workspaceId: string;
  benchId: string;
  taskId: string;
  now: Date;
  chat?: boolean;
  agents?: boolean;
  personal?: boolean;
  os?: string | null;
}

/** What a bench's claim on a task came to. */
export type TaskClaimResult =
  | { kind: 'claimed'; task: Task }
  | { kind: 'bench_full' }
  | { kind: 'no_claude_token' }
  | { kind: 'unavailable' };

/** What a bench's renewal or update under a claim came to: the task as it still stands held, or that the claim is no longer the task's. */
export type TaskLeaseResult =
  { kind: 'held'; task: Task } | { kind: 'lease_lost' };

/** What a bench's finish under a claim came to: the task as it ended, or that the claim is no longer the task's. `transitioned` is true only for the call that moved the task out of a held state, so a repeated or concurrent finish is told apart from the first. */
export type TaskFinishResult =
  { kind: 'ended'; task: Task; transitioned: boolean } | { kind: 'lease_lost' };

export interface TaskUpdateProps {
  workspaceId: string;
  taskId: string;
  claimId: string;
  state: Extract<TaskState, 'running' | 'waiting_on_you' | 'resumable'>;
  sessionId?: string;
  questionId?: string;
  seq?: number;
  now: Date;
}

export interface TaskFinishProps {
  workspaceId: string;
  benchId: string;
  taskId: string;
  claimId: string;
  outcome: TaskOutcome;
  sessionId?: string;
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
  /** Fails the task only while it is still in this state, so a task claimed after the sweep read it is left alone. */
  onlyIfState?: TaskState;
  /** Fails the task only while its last progress is still this moment (`null` for none yet), so a chat that reported after the sweep read it is left alone. */
  lastProgressAt?: Date | null;
  now: Date;
}

export interface TaskCancelProps {
  workspaceId: string;
  taskId: string;
  now: Date;
  /** Set when the work ends because its starter's credentials are gone, as when they left the workspace: the task records `credentials_revoked`. A person's own cancel or stop leaves it unset. */
  revoked?: boolean;
}

/** Which of a bench's queued tasks may be offered to it. Everything is, unless said otherwise. */
export interface TaskOfferOptions {
  /** Chats are left out when `false`. */
  chat?: boolean;
  /** Agent tasks are left out when `false`. */
  agents?: boolean;
  /** Tasks with no agent are left out when `false`. */
  personal?: boolean;
  /** The bench's operating system. Missions that run on the host are left out unless it is a Mac's. */
  os?: string | null;
  /** Tasks that weigh more slots than this are left out. */
  maxSlotWeight?: number;
}

/** A bench, in the one workspace its service account belongs to. */
export interface BenchPlace {
  benchId: string;
  workspaceId: string;
}

/** A task as named within its workspace. */
export interface TaskPlace {
  taskId: string;
  workspaceId: string;
}

/** A research thread as named within its workspace. */
export interface ThreadPlace {
  threadId: string;
  workspaceId: string;
}
