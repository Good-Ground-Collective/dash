import { z } from 'zod';

/** Where a task stands. "Waiting for a bench" is not a state: it is a `queued` task whose bench is offline. `resumable` is a chat whose runner has exited: no bench holds it, and the next message queues it again. */
export const taskStates = [
  'queued',
  'running',
  'waiting_on_you',
  'resumable',
  'done',
  'failed',
  'cancelled',
] as const;

export const taskStateSchema = z.enum(taskStates);

export type TaskState = z.infer<typeof taskStateSchema>;

/** The states a task is in until it ends. */
export const openTaskStates = [
  'queued',
  'running',
  'waiting_on_you',
  'resumable',
] as const satisfies readonly TaskState[];

/** The states in which a bench holds the task and takes one of its slots, so a task waiting on a prompt still counts. */
export const heldTaskStates = [
  'running',
  'waiting_on_you',
] as const satisfies readonly TaskState[];

/** The open states in which no bench holds the task, so the owner may cancel it at once. */
export const unheldTaskStates = [
  'queued',
  'resumable',
] as const satisfies readonly TaskState[];

/** How a bench ends a task it held. */
export const taskOutcomes = [
  'done',
  'failed',
  'cancelled',
] as const satisfies readonly TaskState[];

export const taskOutcomeSchema = z.enum(taskOutcomes);

export type TaskOutcome = z.infer<typeof taskOutcomeSchema>;

/** Why a task began: asked fresh, a follow-up to an earlier answer, or a retry of a failed run. */
export const taskOrigins = ['new', 'follow_up', 'retry'] as const;

export const taskOriginSchema = z.enum(taskOrigins);

export type TaskOrigin = z.infer<typeof taskOriginSchema>;

/** A question's thread is open until the owner marks it answered. A follow-up reopens it. */
export const threadStatuses = ['open', 'answered'] as const;

export const threadStatusSchema = z.enum(threadStatuses);

export type ThreadStatus = z.infer<typeof threadStatusSchema>;

/** What a thread can be linked to. */
export const threadScopeKinds = ['initiative', 'epic'] as const;

export const threadScopeKindSchema = z.enum(threadScopeKinds);

export type ThreadScopeKind = z.infer<typeof threadScopeKindSchema>;

/** The reasons Mission Control itself gives for failing a task. A bench may also send any other code of its own as free text. */
export const taskFailureReasons = [
  'bench_lost',
  'time_limit',
  'silence_limit',
  'bench_removed',
  'credentials_revoked',
] as const;

export type TaskFailureReason = (typeof taskFailureReasons)[number];

/** What a task is: a question a bench researches alone, or a conversation the owner keeps having with a bench's agent. */
export const taskKinds = ['research', 'chat'] as const;

export const taskKindSchema = z.enum(taskKinds);

export type TaskKind = z.infer<typeof taskKindSchema>;
