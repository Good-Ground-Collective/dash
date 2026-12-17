/** A tool call arrived with no session to file it under: the hook left no `sessionId` and `CLAUDE_CODE_SESSION_ID` is not set. */
export class UnknownSessionError extends Error {
  override name = 'UnknownSessionError';

  constructor() {
    super(
      'The Dash tool server does not know which session this call belongs to.',
    );
  }
}

/** A file path in a `publish_artifact` call is relative, and the call carries no absolute working directory to resolve it against. */
export class RelativeArtifactPathError extends Error {
  override name = 'RelativeArtifactPathError';

  constructor(props: { path: string }) {
    super(
      `${props.path} is a relative path, and this call carries no working directory to resolve it against. Give an absolute path.`,
    );
  }
}
