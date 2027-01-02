import type { OpenPreparationChat } from '#src/tasks/contracts/preparation-chats/open-preparation-chat.ts';

/** The database accepted a task write and returned no row to read back. */
export class TaskStoreWriteError extends Error {
  override name = 'TaskStoreWriteError';

  constructor(props: {
    record:
      | 'task'
      | 'research thread'
      | 'task settings'
      | 'task bench settings'
      | 'transcript entry'
      | 'chat message'
      | 'task image';
  }) {
    super(`Storing the ${props.record} returned no row.`);
  }
}

/** A task or bench setting named a bench or thread it may not use. Nothing was stored. */
export class TaskOwnershipError extends Error {
  override name = 'TaskOwnershipError';
  readonly subject: 'bench' | 'thread';

  constructor(props: { subject: 'bench' | 'thread' }) {
    super(`The ${props.subject} belongs to another workspace.`);
    this.subject = props.subject;
  }
}

/** The workspace already has a preparation chat for this objective that has not ended, perhaps a colleague's. Nothing was stored. Fastify answers with `statusCode` and `code`. */
export class PreparationChatAlreadyOpenError extends Error {
  override name = 'PreparationChatAlreadyOpenError';
  readonly statusCode = 409;
  readonly code = 'PREPARATION_CHAT_ALREADY_OPEN';
  readonly threadId: string;
  readonly taskId: string;

  constructor(props: OpenPreparationChat) {
    super('A preparation chat is already open for this objective.');
    this.threadId = props.threadId;
    this.taskId = props.taskId;
  }
}

/** The task is unknown, or of a workspace the signed-in person can't reach it in. Fastify answers with `statusCode` and `code`. */
export class TaskNotFoundError extends Error {
  override name = 'TaskNotFoundError';
  readonly statusCode = 404;
  readonly code = 'TASK_NOT_FOUND';

  constructor(props: { taskId: string }) {
    super(`No task is called “${props.taskId}”.`);
  }
}

/** The thread is unknown, or of another workspace than the signed-in person's. Fastify answers with `statusCode` and `code`. */
export class ThreadNotFoundError extends Error {
  override name = 'ThreadNotFoundError';
  readonly statusCode = 404;
  readonly code = 'THREAD_NOT_FOUND';

  constructor(props: { threadId: string }) {
    super(`No thread is called “${props.threadId}”.`);
  }
}

/** A task was queued without a bench and the person has no default bench. Fastify answers with `statusCode` and `code`. */
export class TaskNoBenchError extends Error {
  override name = 'TaskNoBenchError';
  readonly statusCode = 422;
  readonly code = 'TASK_NO_BENCH';

  constructor() {
    super('Pick a bench to run the task on, or choose a default bench.');
  }
}

/** A bench was not paired to run tasks, so nothing can be queued to it or made its default. Fastify answers with `statusCode` and `code`. */
export class TaskBenchNotPairedForTasksError extends Error {
  override name = 'TaskBenchNotPairedForTasksError';
  readonly statusCode = 422;
  readonly code = 'TASK_BENCH_NOT_PAIRED';

  constructor(props: { benchId: string }) {
    super(`Bench “${props.benchId}” was not paired to run tasks.`);
  }
}

/** Work was aimed at a bench its pairer marked Personal, and someone else owns the work. Fastify answers with `statusCode` and `code`. */
export class TaskBenchPersonalError extends Error {
  override name = 'TaskBenchPersonalError';
  readonly statusCode = 409;
  readonly code = 'TASK_BENCH_PERSONAL';

  constructor(props: { benchId: string }) {
    super(
      `Bench “${props.benchId}” is Personal, so it takes only the work of the person who paired it.`,
    );
  }
}

/** A task named a bench that its agent is not assigned to. Fastify answers with `statusCode` and `code`. */
export class TaskBenchNotAssignedError extends Error {
  override name = 'TaskBenchNotAssignedError';
  readonly statusCode = 409;
  readonly code = 'BENCH_NOT_ASSIGNED';

  constructor(props: { benchId: string }) {
    super(`This agent is not assigned to bench “${props.benchId}”.`);
  }
}

/** The bench asked to claim a task that is taken, cancelled, not its own, or would be one too many for it. Fastify answers with `statusCode` and `code`. */
export class TaskNotClaimableError extends Error {
  override name = 'TaskNotClaimableError';
  readonly statusCode = 409;
  readonly code = 'TASK_NOT_CLAIMABLE';

  constructor(props: { taskId: string }) {
    super(`Task “${props.taskId}” can't be claimed by this bench now.`);
  }
}

/** The bench reported on a task whose claim is no longer its own: it lapsed, the task ended, or another claim took over. Fastify answers with `statusCode` and `code`. */
export class TaskLeaseLostError extends Error {
  override name = 'TaskLeaseLostError';
  readonly statusCode = 409;
  readonly code = 'TASK_LEASE_LOST';

  constructor(props: { taskId: string }) {
    super(`This bench no longer holds task “${props.taskId}”.`);
  }
}

/** The bench posted a message that names another task than the one in the URL. Fastify answers with `statusCode` and `code`. */
export class TaskIdMismatchError extends Error {
  override name = 'TaskIdMismatchError';
  readonly statusCode = 400;
  readonly code = 'TASK_ID_MISMATCH';

  constructor(props: { urlTaskId: string; bodyTaskId: string }) {
    super(
      `The message names task “${props.bodyTaskId}”, but the URL names task “${props.urlTaskId}”.`,
    );
  }
}

/** A retry was asked of a task that did not fail or get cancelled. Fastify answers with `statusCode` and `code`. */
export class TaskNotRetryableError extends Error {
  override name = 'TaskNotRetryableError';
  readonly statusCode = 409;
  readonly code = 'TASK_NOT_RETRYABLE';

  constructor(props: { taskId: string }) {
    super(`Only a failed or cancelled task can be retried: “${props.taskId}”.`);
  }
}

/** A retry was asked of a mission, whose copy would not be one. Fastify answers with `statusCode` and `code`. */
export class TaskIsMissionError extends Error {
  override name = 'TaskIsMissionError';
  readonly statusCode = 409;
  readonly code = 'TASK_IS_MISSION';

  constructor(props: { taskId: string }) {
    super(`Task “${props.taskId}” is a mission and can't be retried.`);
  }
}

/** A follow-up was asked in a mission's thread. Fastify answers with `statusCode` and `code`. */
export class ThreadIsMissionError extends Error {
  override name = 'ThreadIsMissionError';
  readonly statusCode = 409;
  readonly code = 'THREAD_IS_MISSION';

  constructor(props: { threadId: string }) {
    super(`Thread “${props.threadId}” is a mission and takes no follow-up.`);
  }
}

/** A cancel was asked of a task that has already ended. Fastify answers with `statusCode` and `code`. */
export class TaskAlreadyEndedError extends Error {
  override name = 'TaskAlreadyEndedError';
  readonly statusCode = 409;
  readonly code = 'TASK_ALREADY_ENDED';

  constructor(props: { taskId: string }) {
    super(`Task “${props.taskId}” has already ended.`);
  }
}

/** Someone else asked for more of a person's work after its starter left the workspace, whose Claude token the run would draw on. Fastify answers with `statusCode` and `code`. */
export class TaskStarterLeftError extends Error {
  override name = 'TaskStarterLeftError';
  readonly statusCode = 409;
  readonly code = 'TASK_STARTER_LEFT';

  constructor() {
    super(
      "The person who started this is no longer in the workspace, so it can't run.",
    );
  }
}

/** The task sweep workflow was activated before it was registered. */
export class TaskWorkflowsNotRegisteredError extends Error {
  override name = 'TaskWorkflowsNotRegisteredError';

  constructor() {
    super('The task sweep workflow was not registered before activation');
  }
}

/** A task route was called without a signed-in person. Fastify answers with `statusCode` and `code`. */
export class TasksSignInRequiredError extends Error {
  override name = 'TasksSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to use tasks.');
  }
}

/** A chat was started on a bench whose daemon does not report chat support. Fastify answers with `statusCode` and `code`. */
export class TaskBenchCannotChatError extends Error {
  override name = 'TaskBenchCannotChatError';
  readonly statusCode = 422;
  readonly code = 'TASK_BENCH_CANNOT_CHAT';

  constructor(props: { benchId: string }) {
    super(`Bench “${props.benchId}” does not run chats yet.`);
  }
}

/**
 * An edit named a line of the chat that is not a message the person sent. Fastify answers with
 * `statusCode` and `code`.
 */
export class TaskMessageNotFoundError extends Error {
  override name = 'TaskMessageNotFoundError';
  readonly statusCode = 404;
  readonly code = 'TASK_MESSAGE_NOT_FOUND';

  constructor(props: { taskId: string; seq: number }) {
    super(`Line ${props.seq} of task “${props.taskId}” is not your message.`);
  }
}

/**
 * An edit was asked of a message the bench had already fetched. Fastify answers with `statusCode`
 * and `code`.
 */
export class TaskMessageAlreadyTakenError extends Error {
  override name = 'TaskMessageAlreadyTakenError';
  readonly statusCode = 409;
  readonly code = 'TASK_MESSAGE_ALREADY_TAKEN';

  constructor(props: { taskId: string; seq: number }) {
    super(
      `Message ${props.seq} of task “${props.taskId}” has already been taken by the bench.`,
    );
  }
}

/** A chat call was made on a task that is not a chat. Fastify answers with `statusCode` and `code`. */
export class TaskNotChatError extends Error {
  override name = 'TaskNotChatError';
  readonly statusCode = 409;
  readonly code = 'TASK_NOT_CHAT';

  constructor(props: { taskId: string }) {
    super(`Task “${props.taskId}” is not a chat.`);
  }
}

/** A line was written for a task that does not exist, so no workspace can hold it. */
export class TranscriptTaskMissingError extends Error {
  override name = 'TranscriptTaskMissingError';

  constructor(props: { taskId: string }) {
    super(`Cannot write a transcript line: there is no task ${props.taskId}.`);
  }
}
