import type { PublishedArtifact } from '#src/services/artifact-publisher/artifact-publisher.js';

/** `dash-hooks artifact` was run with arguments it cannot use. Only the command line raises it. */
export class ArtifactUsageError extends Error {
  override name = 'ArtifactUsageError';

  constructor(props: { detail: string }) {
    super(`${props.detail}. Run dash-hooks artifact --help for usage`);
  }
}

/** A file given to publish an artifact failed a local check, so nothing was written. */
export class ArtifactContentError extends Error {
  override name = 'ArtifactContentError';

  constructor(props: { file: string; detail: string }) {
    super(`${props.file}: ${props.detail}`);
  }
}

/**
 * A failure after the artifact was written to the outbox. Carries what was published, so a
 * caller reports the artifact as published and never as lost: publishing it again would give the
 * owner two. `recordSaved` says whether the record a later revision looks up was saved.
 */
export abstract class PublishedArtifactError extends Error {
  override name = 'PublishedArtifactError';
  readonly published: PublishedArtifact;
  abstract readonly recordSaved: boolean;

  protected constructor(props: {
    published: PublishedArtifact;
    detail: string;
    cause: unknown;
  }) {
    super(
      `Version ${props.published.version} of artifact ${props.published.artifactId} was published, but ${props.detail}`,
      { cause: props.cause },
    );
    this.published = props.published;
  }
}

/** The record of a published version could not be saved, so a later revision of it will not find it. */
export class ArtifactRecordError extends PublishedArtifactError {
  override name = 'ArtifactRecordError';
  readonly recordSaved = false;

  constructor(props: { published: PublishedArtifact; cause: unknown }) {
    super({ ...props, detail: 'its record could not be saved' });
  }
}

/** The record of a published version is saved, but letting go of the revision lock failed. */
export class ArtifactLockReleaseError extends PublishedArtifactError {
  override name = 'ArtifactLockReleaseError';
  readonly recordSaved = true;

  constructor(props: { published: PublishedArtifact; cause: unknown }) {
    super({ ...props, detail: 'its revision lock could not be released' });
  }
}

/**
 * `dash-hooks artifact` has no session to write into: none was given and the environment names
 * none. Only the command line raises it.
 */
export class ArtifactSessionMissingError extends Error {
  override name = 'ArtifactSessionMissingError';

  constructor() {
    super(
      'No session: pass --session <id>, or run inside a Claude Code session that sets CLAUDE_CODE_SESSION_ID',
    );
  }
}

/**
 * A revision named an artifact this session has not published, so there is no version to follow.
 * Each caller words the advice on what to do instead.
 */
export class UnknownArtifactError extends Error {
  override name = 'UnknownArtifactError';
  readonly artifactId: string;
  readonly sessionId: string;

  constructor(props: { artifactId: string; sessionId: string }) {
    super(
      `Session ${props.sessionId} has not published artifact ${props.artifactId}`,
    );
    this.artifactId = props.artifactId;
    this.sessionId = props.sessionId;
  }
}

/** The artifact envelope did not validate against the standards schema, so nothing was written. */
export class InvalidArtifactEnvelopeError extends Error {
  override name = 'InvalidArtifactEnvelopeError';

  constructor(props: { issues: string[] }) {
    super(`The artifact message is not valid: ${props.issues.join('; ')}`);
  }
}
