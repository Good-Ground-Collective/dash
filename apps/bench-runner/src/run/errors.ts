export class RestrictionNotAppliedError extends Error {
  override name = 'RestrictionNotAppliedError';

  constructor() {
    super('Claude Code was not started with the restriction of the run');
  }
}

export class BoxedRunAsRootError extends Error {
  override name = 'BoxedRunAsRootError';

  constructor() {
    super(
      'A boxed run cannot start: boxed runs must not run as root, since Claude Code refuses to bypass permissions as root',
    );
  }
}

export class NotAPluginFolderError extends Error {
  override name = 'NotAPluginFolderError';

  constructor(path: string) {
    super(`A boxed run cannot start: ${path} is not the folder of one plugin`);
  }
}

export class ClaudeVersionTooOldError extends Error {
  override name = 'ClaudeVersionTooOldError';

  constructor(props: { found: string; minimum: string }) {
    super(
      `claude ${props.found} is older than ${props.minimum}, the oldest version the pinned Agent SDK documents for its default options. Update claude to ${props.minimum} or newer.`,
    );
  }
}

export class ClaudeVersionUnreadableError extends Error {
  override name = 'ClaudeVersionUnreadableError';

  constructor(props: { claudePath: string; detail: string }) {
    super(`Could not read the version of ${props.claudePath}: ${props.detail}`);
  }
}
