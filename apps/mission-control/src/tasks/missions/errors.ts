/** The bench's daemon does not report chat support, and a mission is a chat. Fastify answers with `statusCode` and `code`. */
export class MissionBenchCannotChatError extends Error {
  override name = 'MissionBenchCannotChatError';
  readonly statusCode = 409;
  readonly code = 'TASK_BENCH_CANNOT_CHAT';

  constructor(props: { benchId: string }) {
    super(`Bench “${props.benchId}” does not run chats yet.`);
  }
}

/** The mission runs on the host, and only a Mac runs work there. Fastify answers with `statusCode` and `code`. */
export class MissionHostNeedsMacError extends Error {
  override name = 'MissionHostNeedsMacError';
  readonly statusCode = 409;
  readonly code = 'TASK_HOST_NEEDS_MAC';

  constructor(props: { benchId: string }) {
    super(
      `This mission runs on the host and bench “${props.benchId}” is not a Mac.`,
    );
  }
}

/**
 * The mission runs on the Mac itself, outside any container, and the person did not confirm that.
 * Fastify answers with `statusCode` and `code`.
 */
export class MissionHostNotConfirmedError extends Error {
  override name = 'MissionHostNotConfirmedError';
  readonly statusCode = 409;
  readonly code = 'TASK_HOST_NOT_CONFIRMED';

  constructor() {
    super('This mission runs on the host and was not confirmed.');
  }
}

/** A mission named a Claude token that is not lent to its agent. Fastify answers with `statusCode` and `code`. */
export class MissionClaudeTokenNotLentError extends Error {
  override name = 'MissionClaudeTokenNotLentError';
  readonly statusCode = 422;
  readonly code = 'CLAUDE_TOKEN_NOT_LENT';

  constructor(props: { claudeTokenId: string }) {
    super(
      `Claude token “${props.claudeTokenId}” is not lent to this mission's agent.`,
    );
  }
}

/** The mission takes more slots than its bench has at all, so it could never be claimed. Fastify answers with `statusCode` and `code`. */
export class MissionTooLargeError extends Error {
  override name = 'MissionTooLargeError';
  readonly statusCode = 409;
  readonly code = 'MISSION_TOO_LARGE';

  constructor(props: { weight: number; capacity: number }) {
    super(
      `This mission takes ${props.weight} slots and the bench has ${props.capacity}.`,
    );
  }
}

/** The objective's tracker URL names nothing `flight-rules mission` can run. Fastify answers with `statusCode` and `code`. */
export class MissionScopeUnknownError extends Error {
  override name = 'MissionScopeUnknownError';
  readonly statusCode = 422;
  readonly code = 'OBJECTIVE_HAS_NO_MISSION_SCOPE';

  constructor(props: { objectiveId: string }) {
    super(`Objective “${props.objectiveId}” can't be run as a mission.`);
  }
}

/**
 * A pause, resume or stop was asked of a task that runs no mission. Fastify answers with
 * `statusCode` and `code`.
 */
export class TaskNotMissionError extends Error {
  override name = 'TaskNotMissionError';
  readonly statusCode = 409;
  readonly code = 'NOT_A_MISSION';

  constructor(props: { taskId: string }) {
    super(`Task “${props.taskId}” is not a mission.`);
  }
}

/**
 * A pause, resume or stop was asked of a mission that has ended. Fastify answers with `statusCode`
 * and `code`.
 */
export class MissionTaskEndedError extends Error {
  override name = 'MissionTaskEndedError';
  readonly statusCode = 409;
  readonly code = 'TASK_ENDED';

  constructor(props: { taskId: string }) {
    super(`Mission “${props.taskId}” has already ended.`);
  }
}

/** The workspace already has a mission on this objective that has not ended, perhaps a colleague's. The route answers with that mission. */
export class MissionAlreadyRunningError extends Error {
  override name = 'MissionAlreadyRunningError';
  readonly statusCode = 409;
  readonly code = 'MISSION_ALREADY_RUNNING';
  readonly threadId: string;
  readonly taskId: string;

  constructor(props: { threadId: string; taskId: string }) {
    super('A mission is already running on this objective.');
    this.threadId = props.threadId;
    this.taskId = props.taskId;
  }
}
