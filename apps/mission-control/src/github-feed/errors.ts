import { PullReviewPermissionWording } from '#src/github-feed/services/pull-review-submissions/pull-review-permission-wording.ts';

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

/** Fastify answers with `statusCode` and `code`. */
export class PullRequestSignInRequiredError extends Error {
  override name = 'PullRequestSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to read a pull request.');
  }
}

/** Fastify answers with `statusCode` and `code`. A review is the person's own act, so Dash needs to know which GitHub account is theirs. A 403, because the web reads a 401 as signed out. */
export class GithubLoginNotLinkedError extends Error {
  override name = 'GithubLoginNotLinkedError';
  readonly statusCode = 403;
  readonly code = 'GITHUB_LOGIN_NOT_LINKED';

  constructor() {
    super(PullReviewPermissionWording.loginNotLinked());
  }
}

/** Fastify answers with `statusCode` and `code`. The pull request is not in a repository one of the workspace's connections reads, or GitHub no longer has it. */
export class PullRequestUnknownError extends Error {
  override name = 'PullRequestUnknownError';
  readonly statusCode = 404;
  readonly code = 'PULL_REQUEST_NOT_FOUND';

  constructor(props: { id: string }) {
    super(`You have no pull request ${props.id}`);
  }
}

/** Fastify answers with `statusCode` and `code`. The web app shows the message as it is. */
export class PullRequestForbiddenError extends Error {
  override name = 'PullRequestForbiddenError';
  readonly statusCode = 403;
  readonly code = 'PULL_REQUEST_FORBIDDEN';

  constructor(props: { cause: unknown }) {
    super('Dash can’t read pull requests of this repo', {
      cause: props.cause,
    });
  }
}

/** Fastify answers with `statusCode` and `code`. GitHub is limiting how fast Dash may read, so asking again shortly can work. */
export class PullRequestRateLimitedError extends Error {
  override name = 'PullRequestRateLimitedError';
  readonly statusCode = 429;
  readonly code = 'PULL_REQUEST_RATE_LIMITED';
  readonly resetAt: Date | null;

  constructor(props: { cause: unknown; resetAt?: Date | null }) {
    super('GitHub is rate-limiting Dash; try again shortly', {
      cause: props.cause,
    });
    this.resetAt = props.resetAt ?? null;
  }
}

/** Fastify answers with `statusCode` and `code`. GitHub refused the repository's guest token, so it has to be replaced. */
export class PullRequestGuestTokenRejectedError extends Error {
  override name = 'PullRequestGuestTokenRejectedError';
  readonly statusCode = 403;
  readonly code = 'GUEST_TOKEN_REJECTED';

  constructor(props: { cause: unknown }) {
    super('GitHub no longer accepts the guest token for this repo', {
      cause: props.cause,
    });
  }
}

/** Fastify answers with `statusCode` and `code`. Dash can't open the stored guest token, so it has to be added again. */
export class PullRequestGuestTokenUnreadableError extends Error {
  override name = 'PullRequestGuestTokenUnreadableError';
  readonly statusCode = 503;
  readonly code = 'GUEST_TOKEN_UNREADABLE';

  constructor() {
    super(
      'Dash can no longer read the guest token for this repo; it has to be added again',
    );
  }
}

/** Fastify answers with `statusCode` and `code`. GitHub couldn't be reached for the guest token, so asking again later can work. The web app shows the message as it is. */
export class PullRequestUnavailableError extends Error {
  override name = 'PullRequestUnavailableError';
  readonly statusCode = 503;
  readonly code = 'PULL_REQUEST_UNAVAILABLE';

  constructor(props: { cause: unknown }) {
    super('Dash can’t reach GitHub for this pull request; try again shortly', {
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

/** Fastify answers with `statusCode` and `code`. The connection does not exist or belongs to another workspace, and the answer is the same either way. */
export class ReviewBotConnectionUnknownError extends Error {
  override name = 'ReviewBotConnectionUnknownError';
  readonly statusCode = 404;
  readonly code = 'CONNECTION_NOT_FOUND';

  constructor(props: { connectionId: string }) {
    super(`This workspace has no GitHub connection ${props.connectionId}`);
  }
}
