import type { JiraServiceAccountRefusal } from '#src/connections/contracts/jira-service-accounts/jira-service-accounts.ts';

const refusals = {
  'sign-in-refused': 'Atlassian refused that client ID and secret.',
  'no-site-access':
    'The service account signed in but can’t reach the site. Give it access to Jira there.',
} as const satisfies Record<JiraServiceAccountRefusal, string>;

/** Fastify answers with `statusCode` and `code`. The workspace has not connected the site, and keeps no service account for it. */
export class JiraServiceAccountSiteNotFoundError extends Error {
  override name = 'JiraServiceAccountSiteNotFoundError';
  readonly statusCode = 404;
  readonly code = 'JIRA_SITE_NOT_FOUND';

  constructor(props: { site: string }) {
    super(`This workspace has no Jira site ${props.site}`);
  }
}

/** Fastify answers with `statusCode` and `code`. The workspace keeps no service account for the site. */
export class JiraServiceAccountNotFoundError extends Error {
  override name = 'JiraServiceAccountNotFoundError';
  readonly statusCode = 404;
  readonly code = 'JIRA_SERVICE_ACCOUNT_NOT_FOUND';

  constructor(props: { site: string }) {
    super(`${props.site} has no service account`);
  }
}

/** Fastify answers with `statusCode` and `code`. Atlassian refuses the account. */
export class JiraServiceAccountRefusedError extends Error {
  override name = 'JiraServiceAccountRefusedError';
  readonly statusCode = 422;
  readonly code = 'JIRA_SERVICE_ACCOUNT_REFUSED';
  readonly reason: JiraServiceAccountRefusal;

  constructor(props: { reason: JiraServiceAccountRefusal }) {
    super(refusals[props.reason]);
    this.reason = props.reason;
  }
}

/** Fastify answers with `statusCode` and `code`. Atlassian gave no usable answer, so the account is neither accepted nor refused. It carries no cause, which could hold a request. */
export class JiraServiceAccountUnavailableError extends Error {
  override name = 'JiraServiceAccountUnavailableError';
  readonly statusCode = 502;
  readonly code = 'JIRA_SERVICE_ACCOUNT_UNAVAILABLE';

  constructor() {
    super('Atlassian didn’t answer. Try again in a moment.');
  }
}

/** Fastify answers with `statusCode` and `code`. The stored secret no longer opens, as after the Jira token secret changed. */
export class JiraServiceAccountSecretUnreadableError extends Error {
  override name = 'JiraServiceAccountSecretUnreadableError';
  readonly statusCode = 422;
  readonly code = 'JIRA_SERVICE_ACCOUNT_SECRET_UNREADABLE';

  constructor() {
    super('Dash can’t read the stored secret any more. Add the account again.');
  }
}
