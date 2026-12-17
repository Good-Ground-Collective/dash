import type { PublishedArtifact } from '#src/services/artifact-publisher/artifact-publisher.js';

/** `dash-hooks artifact` was run with arguments it cannot use. */
export class ArtifactUsageError extends Error {
  override name = 'ArtifactUsageError';

  constructor(props: { detail: string }) {
    super(`${props.detail}. Run dash-hooks artifact --help for usage`);
  }
}

/** A file given to `dash-hooks artifact` failed a local check, so nothing was written. */
export class ArtifactContentError extends Error {
  override name = 'ArtifactContentError';

  constructor(props: { file: string; detail: string }) {
    super(`${props.file}: ${props.detail}`);
  }
}

/** The artifact is in the outbox, but the record of its version could not be saved, so a later revision of it will not find it. Carries what was published, because the artifact is out whether or not the record is. */
export class ArtifactRecordError extends Error {
  override name = 'ArtifactRecordError';
  readonly published: PublishedArtifact;

  constructor(props: { published: PublishedArtifact; cause: unknown }) {
    super(
      `Version ${props.published.version} of artifact ${props.published.artifactId} was published, but its record could not be saved`,
      { cause: props.cause },
    );
    this.published = props.published;
  }
}

/** `dash-hooks artifact` has no session to write into: none was given and the environment names none. */
export class ArtifactSessionMissingError extends Error {
  override name = 'ArtifactSessionMissingError';

  constructor() {
    super(
      'No session: pass --session <id>, or run inside a Claude Code session that sets CLAUDE_CODE_SESSION_ID',
    );
  }
}

/** `--artifact` named an artifact this session has not published, so there is no version to follow. */
export class UnknownArtifactError extends Error {
  override name = 'UnknownArtifactError';

  constructor(props: { artifactId: string; sessionId: string }) {
    super(
      `Session ${props.sessionId} has not published artifact ${props.artifactId}; leave out --artifact to publish a new one`,
    );
  }
}

/** The artifact envelope did not validate against the standards schema, so nothing was written. */
export class InvalidArtifactEnvelopeError extends Error {
  override name = 'InvalidArtifactEnvelopeError';

  constructor(props: { issues: string[] }) {
    super(`The artifact message is not valid: ${props.issues.join('; ')}`);
  }
}
