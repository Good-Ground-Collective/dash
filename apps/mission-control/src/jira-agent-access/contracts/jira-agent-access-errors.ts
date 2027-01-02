const adminRefusals = {
  'no-connection':
    'Add your own Jira connection for this site first. Only a Jira admin there can connect the app.',
  'not-admin':
    'Your Jira login isn’t an admin of this site. Ask a Jira admin to connect the app.',
  'login-refused':
    'Jira refused your login for this site. Add your Jira connection again.',
} as const;

export type JiraSiteAdminRefusal = keyof typeof adminRefusals;

/** Fastify answers with `statusCode` and `code`. The workspace has not connected the site. */
export class JiraAgentSiteNotFoundError extends Error {
  override name = 'JiraAgentSiteNotFoundError';
  readonly statusCode = 404;
  readonly code = 'JIRA_SITE_NOT_FOUND';

  constructor(props: { site: string }) {
    super(`This workspace has no Jira site ${props.site}`);
  }
}

/** Fastify answers with `statusCode` and `code`. The person has not shown they administer the site. */
export class JiraSiteAdminRequiredError extends Error {
  override name = 'JiraSiteAdminRequiredError';
  readonly statusCode = 403;
  readonly code = 'JIRA_SITE_ADMIN_REQUIRED';
  readonly reason: JiraSiteAdminRefusal;

  constructor(props: { reason: JiraSiteAdminRefusal }) {
    super(adminRefusals[props.reason]);
    this.reason = props.reason;
  }
}

/** Fastify answers with `statusCode` and `code`. The site has no install of the app in use. */
export class JiraAppNotInstalledError extends Error {
  override name = 'JiraAppNotInstalledError';
  readonly statusCode = 404;
  readonly code = 'JIRA_APP_NOT_INSTALLED';

  constructor(props: { site: string }) {
    super(`Install the Dash app on ${props.site} first.`);
  }
}

/** Fastify answers with `statusCode` and `code`. The workspace has not connected the app on the site. */
export class JiraAppNotConnectedError extends Error {
  override name = 'JiraAppNotConnectedError';
  readonly statusCode = 404;
  readonly code = 'JIRA_APP_NOT_CONNECTED';

  constructor(props: { site: string }) {
    super(`${props.site} has no app connected`);
  }
}

/** Fastify answers with `statusCode` and `code`. Atlassian gave no usable answer while connecting. It carries no cause, which could hold a request. */
export class JiraAppUnavailableError extends Error {
  override name = 'JiraAppUnavailableError';
  readonly statusCode = 502;
  readonly code = 'JIRA_APP_UNAVAILABLE';

  constructor() {
    super('Atlassian didn’t answer. Try again in a moment.');
  }
}
