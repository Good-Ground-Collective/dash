/** The workflows were used before `registerWorkflows` ran. */
export class JiraDueNotRegisteredError extends Error {
  override name = 'JiraDueNotRegisteredError';

  constructor() {
    super('Jira due-issue workflows are not registered yet.');
  }
}

/** A Jira site's stored token no longer opens, as after the Jira token secret changed. Its owner adds the site again. */
export class JiraDueCredentialsUnreadableError extends Error {
  override name = 'JiraDueCredentialsUnreadableError';

  constructor(props: { connectionId: string }) {
    super(
      `Connection ${props.connectionId} holds Jira credentials that no longer open`,
    );
  }
}
