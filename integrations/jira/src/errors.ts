/** Jira refused the site, email and API token, or the account may not read what Dash asked for. The reconcile shows that the connection needs fixing. */
export class JiraAccessRefusedError extends Error {
  override name = 'JiraAccessRefusedError';
  readonly status: number;

  constructor(props: { status: number; site: string }) {
    super(
      `Jira (${props.site}) refused the credentials with status ${String(props.status)}`,
    );
    this.status = props.status;
  }
}

/** Jira answered a search with a status Dash has no meaning for, such as a server error or a malformed query. `messages` are the `errorMessages` Jira sent, when it sent any. */
export class JiraRequestFailedError extends Error {
  override name = 'JiraRequestFailedError';
  readonly status: number;
  readonly messages: readonly string[];

  constructor(props: {
    status: number;
    site: string;
    messages: readonly string[];
  }) {
    super(
      `Jira (${props.site}) answered a search with status ${String(props.status)}`,
    );
    this.status = props.status;
    this.messages = props.messages;
  }
}

/** Jira answered with a body Dash cannot read, such as a changed shape or a key that is not a key. `cause` holds the parse failure. */
export class JiraResponseUnreadableError extends Error {
  override name = 'JiraResponseUnreadableError';

  constructor(props: { site: string; cause: unknown }) {
    super(`Jira (${props.site}) answered with a body Dash cannot read`, {
      cause: props.cause,
    });
  }
}

/** Dash could not reach Jira at all. `cause` holds the network failure. */
export class JiraUnreachableError extends Error {
  override name = 'JiraUnreachableError';

  constructor(props: { site: string; cause: unknown }) {
    super(`Jira (${props.site}) could not be reached`, { cause: props.cause });
  }
}
