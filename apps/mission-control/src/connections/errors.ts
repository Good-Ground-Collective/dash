/** An installation can only be recorded for someone who has authorized the app, so Dash can check it is theirs. */
export class AccountNotLinkedError extends Error {
  override name = 'AccountNotLinkedError';

  constructor(props: { provider: string }) {
    super(
      `Authorize the ${props.provider} app before recording an installation`,
    );
  }
}

export class InstallationNotYoursError extends Error {
  override name = 'InstallationNotYoursError';

  constructor(props: { installationId: string }) {
    super(
      `Installation ${props.installationId} is not one your linked account can manage`,
    );
  }
}

export class AccountLinkedElsewhereError extends Error {
  override name = 'AccountLinkedElsewhereError';

  constructor(props: { login: string }) {
    super(`${props.login} is already linked to another Dash principal`);
  }
}

/** A sealed token didn't open: it was altered, sealed for another row, or sealed under another secret. */
export class SealedTokenError extends Error {
  override name = 'SealedTokenError';

  constructor(props: { cause: unknown }) {
    super('A stored token could not be decrypted', { cause: props.cause });
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class SignInRequiredError extends Error {
  override name = 'SignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to connect an account.');
  }
}

export class WebhookSignatureRejectedError extends Error {
  override name = 'WebhookSignatureRejectedError';
  readonly statusCode = 401;
  readonly code = 'WEBHOOK_SIGNATURE_REJECTED';

  constructor() {
    super('The delivery signature does not match the webhook secret.');
  }
}

export class ConnectionNotStoredError extends Error {
  override name = 'ConnectionNotStoredError';

  constructor() {
    super('Upsert into connection returned no row');
  }
}

export class WebhookWorkflowsNotRegisteredError extends Error {
  override name = 'WebhookWorkflowsNotRegisteredError';

  constructor() {
    super('Register the webhook workflows before using them');
  }
}

export class SuspensionRecheckNotRegisteredError extends Error {
  override name = 'SuspensionRecheckNotRegisteredError';

  constructor() {
    super('Register the suspension recheck workflow before activating it');
  }
}

/** Fastify answers with `statusCode` and `code`. The connection is not the signed-in person's, or doesn't exist, or its provider takes no Projects token: the same answer for all three, so ids can't be probed. */
export class ProjectsTokenConnectionNotFoundError extends Error {
  override name = 'ProjectsTokenConnectionNotFoundError';
  readonly statusCode = 404;
  readonly code = 'CONNECTION_NOT_FOUND';

  constructor(props: { connectionId: string }) {
    super(`You have no connection ${props.connectionId} that takes a token`);
  }
}

/** Why a Projects token was refused. */
export type ProjectsTokenRefusal =
  | 'rejected'
  | 'wrong-account'
  | 'fine-grained'
  | 'missing-scope'
  | 'organisation';

/** Fastify answers with `statusCode` and `code`. The message is shown to the person and never contains the token. */
export class ProjectsTokenRefusedError extends Error {
  override name = 'ProjectsTokenRefusedError';
  readonly statusCode = 422;
  readonly code = 'PROJECTS_TOKEN_REFUSED';
  readonly reason: ProjectsTokenRefusal;

  constructor(props: { reason: ProjectsTokenRefusal; message: string }) {
    super(props.message);
    this.reason = props.reason;
  }
}

/** Fastify answers with `statusCode` and `code`. The site is not the signed-in person's, or doesn't exist: the same answer for both, so ids can't be probed. */
export class JiraSiteNotFoundError extends Error {
  override name = 'JiraSiteNotFoundError';
  readonly statusCode = 404;
  readonly code = 'JIRA_SITE_NOT_FOUND';

  constructor(props: { connectionId: string }) {
    super(`You have no Jira site ${props.connectionId}`);
  }
}

/** Why a Jira site was refused. */
export type JiraSiteRefusal =
  'wrong-site' | 'bad-credentials' | 'no-jira-access' | 'already-connected';

/** Fastify answers with `statusCode` and `code`. The message is shown to the person and never contains the token. */
export class JiraSiteRefusedError extends Error {
  override name = 'JiraSiteRefusedError';
  readonly statusCode = 422;
  readonly code = 'JIRA_SITE_REFUSED';
  readonly reason: JiraSiteRefusal;

  constructor(props: { reason: JiraSiteRefusal; message: string }) {
    super(props.message);
    this.reason = props.reason;
  }
}

/** Fastify answers with `statusCode` and `code`. Atlassian gave no usable answer, so the credentials are neither accepted nor refused. */
export class JiraSiteUnavailableError extends Error {
  override name = 'JiraSiteUnavailableError';
  readonly statusCode = 502;
  readonly code = 'JIRA_SITE_UNAVAILABLE';

  constructor(props: { cause: unknown }) {
    super(
      'Atlassian didn’t answer. Nothing was saved; try again in a moment.',
      {
        cause: props.cause,
      },
    );
  }
}

/** Fastify answers with `statusCode` and `code`. Adding or removing a site is limited so a stolen session can't use Dash to test guessed tokens. */
export class JiraSiteRateLimitedError extends Error {
  override name = 'JiraSiteRateLimitedError';
  readonly statusCode = 429;
  readonly code = 'JIRA_SITE_RATE_LIMITED';

  constructor(props: { retryAfterSeconds: number }) {
    super(
      `Too many site changes. Try again in ${props.retryAfterSeconds} seconds.`,
    );
  }
}

/** Fastify answers with `statusCode` and `code`. Saving or removing a token is limited so a stolen session can't use Dash to test guessed tokens. */
export class ProjectsTokenRateLimitedError extends Error {
  override name = 'ProjectsTokenRateLimitedError';
  readonly statusCode = 429;
  readonly code = 'PROJECTS_TOKEN_RATE_LIMITED';

  constructor(props: { retryAfterSeconds: number }) {
    super(
      `Too many token changes. Try again in ${props.retryAfterSeconds} seconds.`,
    );
  }
}
