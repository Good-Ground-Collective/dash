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

/**
 * A file in a `publish_artifact` call is not in a folder the tool may publish from. Carries the
 * folders that were allowed, the ones left out for being the home folder or containing it, and
 * whether the home folder was known at all.
 */
export class OutsideArtifactFoldersError extends Error {
  override name = 'OutsideArtifactFoldersError';
  readonly file: string;
  readonly allowedFolders: string[];
  readonly homeOrAboveFolders: string[];
  readonly homeKnown: boolean;

  constructor(props: {
    file: string;
    allowedFolders: string[];
    homeOrAboveFolders: string[];
    homeKnown: boolean;
  }) {
    const allowed =
      props.allowedFolders.length === 0
        ? 'none'
        : props.allowedFolders.join(', ');
    const excluded =
      props.homeOrAboveFolders.length === 0
        ? ''
        : ` Not counted, because it is the home folder or contains it: ${props.homeOrAboveFolders.join(', ')}.`;
    const homeNotKnownNote = props.homeKnown
      ? ''
      : ' The home folder of this machine is not known, so no folder counts.';

    super(
      `${props.file}: publish_artifact publishes only files in the working folder, the git checkout it is in, or a temporary folder, and this file is in none of them. Allowed folders for this call: ${allowed}.${excluded}${homeNotKnownNote}`,
    );
    this.file = props.file;
    this.allowedFolders = props.allowedFolders;
    this.homeOrAboveFolders = props.homeOrAboveFolders;
    this.homeKnown = props.homeKnown;
  }
}
