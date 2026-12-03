/** The person who made a connection hasn't linked their GitHub account, so Dash can't tell whose work to read. */
export class ViewerNotLinkedError extends Error {
  override name = 'ViewerNotLinkedError';

  constructor() {
    super(
      'Authorize the GitHub app in Dash so it knows which GitHub account is yours.',
    );
  }
}

/** An owned connection without an installation can't be read with the App. */
export class ConnectionNotReadableError extends Error {
  override name = 'ConnectionNotReadableError';

  constructor(props: { connectionId: string }) {
    super(`Connection ${props.connectionId} has no installation to read`);
  }
}

/** A guest connection's token can't be opened, as after the guest token secret changed, so the person has to add it again. */
export class GuestTokenUnreadableError extends Error {
  override name = 'GuestTokenUnreadableError';

  constructor(props: { connectionId: string }) {
    super(
      `Connection ${props.connectionId} has a token Dash can no longer read`,
    );
  }
}

export class ConnectorUnknownError extends Error {
  override name = 'ConnectorUnknownError';

  constructor(props: { connectionId: string }) {
    super(
      `Connection ${props.connectionId} has no connecting person to read for`,
    );
  }
}

export class InstallationSuspendedError extends Error {
  override name = 'InstallationSuspendedError';

  constructor() {
    super('The GitHub App installation is suspended, so Dash can’t read it.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class FeedSignInRequiredError extends Error {
  override name = 'FeedSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to read your GitHub feed.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class WatchedChecksSignInRequiredError extends Error {
  override name = 'WatchedChecksSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to choose which checks you watch.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class CheckJobSignInRequiredError extends Error {
  override name = 'CheckJobSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to read a failing check’s log.');
  }
}

/** Fastify answers with `statusCode` and `code`. The job is not one of a repository the signed-in person connected, or GitHub no longer has it. */
export class CheckJobUnknownError extends Error {
  override name = 'CheckJobUnknownError';
  readonly statusCode = 404;
  readonly code = 'CHECK_JOB_NOT_FOUND';

  constructor(props: { jobId: number }) {
    super(`You have no check job ${String(props.jobId)}`);
  }
}

/** Fastify answers with `statusCode` and `code`. The web app shows the message as it is. */
export class CheckLogsForbiddenError extends Error {
  override name = 'CheckLogsForbiddenError';
  readonly statusCode = 403;
  readonly code = 'CHECK_LOGS_FORBIDDEN';

  constructor(props: { cause: unknown }) {
    super('Dash can’t read logs for this repo', { cause: props.cause });
  }
}

/** Fastify answers with `statusCode` and `code`. GitHub is limiting how fast Dash may read, so asking again shortly can work. */
export class CheckLogsRateLimitedError extends Error {
  override name = 'CheckLogsRateLimitedError';
  readonly statusCode = 429;
  readonly code = 'CHECK_LOGS_RATE_LIMITED';

  constructor(props: { cause: unknown }) {
    super('GitHub is rate-limiting Dash; try again shortly', {
      cause: props.cause,
    });
  }
}

/** The id names no rule of the signed-in person. */
export class WatchRuleNotFoundError extends Error {
  override name = 'WatchRuleNotFoundError';
  readonly statusCode = 404;
  readonly code = 'WATCH_RULE_NOT_FOUND';

  constructor(props: { id: string }) {
    super(`You have no watch rule ${props.id}`);
  }
}

export class ReconcileNotRegisteredError extends Error {
  override name = 'ReconcileNotRegisteredError';

  constructor() {
    super('Register the GitHub reconcile workflows before using them');
  }
}

/** A connection read's follow-up is keyed by the read's workflow id, so the read must run as a workflow. */
export class ReconcileOutsideWorkflowError extends Error {
  override name = 'ReconcileOutsideWorkflowError';

  constructor() {
    super('A connection read ran outside a DBOS workflow');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ReviewSnoozeSignInRequiredError extends Error {
  override name = 'ReviewSnoozeSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to snooze review requests.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ReviewSnoozeInPastError extends Error {
  override name = 'ReviewSnoozeInPastError';
  readonly statusCode = 400;
  readonly code = 'SNOOZE_IN_PAST';

  constructor() {
    super('A snooze has to end in the future.');
  }
}
