/** A tool call arrived with no session to file it under: the hook left no `sessionId` and `CLAUDE_CODE_SESSION_ID` is not set. */
export class UnknownSessionError extends Error {
  override name = 'UnknownSessionError';

  constructor() {
    super(
      'The Dash tool server does not know which session this call belongs to.',
    );
  }
}
