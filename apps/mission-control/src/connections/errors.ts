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

/** An installation belongs to at most one workspace, and another one has it. The message never names that workspace. */
export class InstallationInOtherWorkspaceError extends Error {
  override name = 'InstallationInOtherWorkspaceError';

  constructor(props: { installationId: string }) {
    super(
      `Installation ${props.installationId} is connected to another workspace`,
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

export class WebhookNotFoundError extends Error {
  override name = 'WebhookNotFoundError';
  readonly statusCode = 404;
  readonly code = 'WEBHOOK_NOT_FOUND';

  constructor() {
    super('No webhook has this address.');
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

/** Fastify answers with `statusCode` and `code`. The connection is not the active workspace's, or doesn't exist, or its provider takes no Projects token: the same answer for all three, so ids can't be probed. */
export class ProjectsTokenConnectionNotFoundError extends Error {
  override name = 'ProjectsTokenConnectionNotFoundError';
  readonly statusCode = 404;
  readonly code = 'CONNECTION_NOT_FOUND';

  constructor(props: { connectionId: string }) {
    super(
      `This workspace has no connection ${props.connectionId} that takes a token`,
    );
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

/** Fastify answers with `statusCode` and `code`. The site is not the active workspace's, or doesn't exist: the same answer for both, so ids can't be probed. */
export class JiraSiteNotFoundError extends Error {
  override name = 'JiraSiteNotFoundError';
  readonly statusCode = 404;
  readonly code = 'JIRA_SITE_NOT_FOUND';

  constructor(props: { connectionId: string }) {
    super(`This workspace has no Jira site ${props.connectionId}`);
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

/**
 * Fastify answers with `statusCode` and `code`. Atlassian refused the site's stored email and
 * token, or Dash can no longer read them, while changing its webhook.
 */
export class JiraCredentialsRejectedError extends Error {
  override name = 'JiraCredentialsRejectedError';
  readonly statusCode = 422;
  readonly code = 'JIRA_CREDENTIALS_REJECTED';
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

/**
 * Fastify answers with `statusCode` and `code`. The person's Atlassian account may not administer
 * the site, so it can't manage its webhooks.
 */
export class JiraWebhookAdminRequiredError extends Error {
  override name = 'JiraWebhookAdminRequiredError';
  readonly statusCode = 403;
  readonly code = 'JIRA_ADMIN_REQUIRED';

  constructor(props: { site: string; cause: unknown }) {
    super(
      `Only a Jira admin can manage webhooks on ${props.site}. Ask one to register it from their own account.`,
      { cause: props.cause },
    );
  }
}

/** Fastify answers with `statusCode` and `code`. There is no webhook to rotate yet. */
export class JiraWebhookNotRegisteredError extends Error {
  override name = 'JiraWebhookNotRegisteredError';
  readonly statusCode = 409;
  readonly code = 'JIRA_WEBHOOK_NOT_REGISTERED';

  constructor(props: { site: string }) {
    super(`${props.site} has no webhook registered. Register it first.`);
  }
}

/**
 * Fastify answers with `statusCode` and `code`. The workspace is already registering or
 * rotating the same site's webhook.
 */
export class JiraWebhookBusyError extends Error {
  override name = 'JiraWebhookBusyError';
  readonly statusCode = 409;
  readonly code = 'JIRA_WEBHOOK_BUSY';

  constructor(props: { site: string }) {
    super(
      `The webhook for ${props.site} is already being changed. Try again in a moment.`,
    );
  }
}

/**
 * Fastify answers with `statusCode` and `code`. Adding or removing a site is limited so a stolen
 * session can't use Dash to test guessed tokens, and changing its webhook counts too.
 */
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

/** Fastify answers with `statusCode` and `code`. The id is not a GitHub connection of the active workspace. */
export class GithubConnectionNotFoundError extends Error {
  override name = 'GithubConnectionNotFoundError';
  readonly statusCode = 404;
  readonly code = 'GITHUB_CONNECTION_NOT_FOUND';

  constructor(props: { connectionId: string }) {
    super(`This workspace has no GitHub connection ${props.connectionId}`);
  }
}

/** Fastify answers with `statusCode` and `code`. A personal account's Projects need its owner's Projects token, which is missing or no longer accepted. */
export class GithubProjectsUnreadableError extends Error {
  override name = 'GithubProjectsUnreadableError';
  readonly statusCode = 422;
  readonly code = 'GITHUB_PROJECTS_UNREADABLE';

  constructor(props: { message: string; cause?: unknown }) {
    super(props.message, { cause: props.cause });
  }
}

/** Fastify answers with `statusCode` and `code`. GitHub's hourly budget for the connection is spent, so its Projects can't be listed until it resets. */
export class GithubProjectsRateLimitedError extends Error {
  override name = 'GithubProjectsRateLimitedError';
  readonly statusCode = 429;
  readonly code = 'GITHUB_PROJECTS_RATE_LIMITED';

  constructor(props: { resetAt: Date; cause?: unknown }) {
    super(
      `GitHub’s rate limit for this connection is used up. Try again after ${props.resetAt.toISOString().slice(11, 16)} UTC.`,
      { cause: props.cause },
    );
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class GithubProjectFollowLimitError extends Error {
  override name = 'GithubProjectFollowLimitError';
  readonly statusCode = 422;
  readonly code = 'GITHUB_PROJECT_FOLLOW_LIMIT';

  constructor(props: { limit: number }) {
    super(
      `A connection follows at most ${props.limit} Projects. Unfollow one first.`,
    );
  }
}

/** Fastify answers with `statusCode` and `code`. The connection is not a GitHub guest connection of the active workspace, or doesn't exist: the same answer for both, so ids can't be probed. */
export class GithubGuestNotFoundError extends Error {
  override name = 'GithubGuestNotFoundError';
  readonly statusCode = 404;
  readonly code = 'GITHUB_GUEST_NOT_FOUND';

  constructor(props: { connectionId: string }) {
    super(
      `This workspace has no GitHub guest connection ${props.connectionId}`,
    );
  }
}

/** Why a GitHub guest token was refused. */
export type GithubGuestRefusal =
  | 'bad-token'
  | 'fine-grained'
  | 'missing-scope'
  | 'sso-required'
  | 'organization-forbids'
  | 'wrong-organization'
  | 'already-connected';

/** Fastify answers with `statusCode` and `code`. The message is shown to the person and never contains the token. */
export class GithubGuestRefusedError extends Error {
  override name = 'GithubGuestRefusedError';
  readonly statusCode = 422;
  readonly code = 'GITHUB_GUEST_REFUSED';
  readonly reason: GithubGuestRefusal;

  constructor(props: { reason: GithubGuestRefusal; message: string }) {
    super(props.message);
    this.reason = props.reason;
  }
}

/** Fastify answers with `statusCode` and `code`. GitHub gave no usable answer, so the token is neither accepted nor refused. */
export class GithubGuestUnavailableError extends Error {
  override name = 'GithubGuestUnavailableError';
  readonly statusCode = 502;
  readonly code = 'GITHUB_GUEST_UNAVAILABLE';

  constructor(props: { cause: unknown; retryAt?: Date }) {
    super(
      props.retryAt === undefined
        ? 'GitHub didn’t answer. Nothing was saved; try again in a moment.'
        : `GitHub’s rate limit for this token is used up. Nothing was saved; try again after ${props.retryAt.toISOString().slice(11, 16)} UTC.`,
      { cause: props.cause },
    );
  }
}

/** Fastify answers with `statusCode` and `code`. Adding or removing a guest connection is limited so a stolen session can't use Dash to test guessed tokens. */
export class GithubGuestRateLimitedError extends Error {
  override name = 'GithubGuestRateLimitedError';
  readonly statusCode = 429;
  readonly code = 'GITHUB_GUEST_RATE_LIMITED';

  constructor(props: { retryAfterSeconds: number }) {
    super(
      `Too many token changes. Try again in ${props.retryAfterSeconds} seconds.`,
    );
  }
}

/** Fastify answers with `statusCode` and `code`. A write as the person can't go ahead because they never authorized the App or GitHub has revoked their grant. It is a 403, as the web reads a 401 as signed out of Dash. */
export class GithubAuthorizeAgainError extends Error {
  override name = 'GithubAuthorizeAgainError';
  readonly statusCode = 403;
  readonly code = 'GITHUB_AUTHORIZE_AGAIN';

  constructor(props: { cause?: unknown } = {}) {
    super('Authorize the Dash GitHub App again to post as yourself.', {
      cause: props.cause,
    });
  }
}
