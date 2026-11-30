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

/** Jira answered a search with a status Dash has no meaning for, such as a server error or a malformed query. */
export class JiraRequestFailedError extends Error {
  override name = 'JiraRequestFailedError';
  readonly status: number;

  constructor(props: { status: number; site: string }) {
    super(
      `Jira (${props.site}) answered a search with status ${String(props.status)}`,
    );
    this.status = props.status;
  }
}
