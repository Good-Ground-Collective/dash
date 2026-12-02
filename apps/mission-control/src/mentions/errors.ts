/** The mention workflows were used before `registerWorkflows` ran. */
export class MentionsNotRegisteredError extends Error {
  override name = 'MentionsNotRegisteredError';

  constructor() {
    super('Mention workflows are not registered yet.');
  }
}

/** A connection's stored token no longer opens, as after its token secret changed. Its owner adds the connection again. */
export class MentionCredentialsUnreadableError extends Error {
  override name = 'MentionCredentialsUnreadableError';

  constructor(props: { connectionId: string }) {
    super(
      `Connection ${props.connectionId} holds credentials that no longer open`,
    );
  }
}
