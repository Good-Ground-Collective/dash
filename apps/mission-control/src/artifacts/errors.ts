/** The object store could not be reached or refused a request for a reason other than the object being absent. */
export class ObjectStoreError extends Error {
  override name = 'ObjectStoreError';
  readonly operation: string;
  readonly key: string;
  readonly storeStatusCode: number | null;

  constructor(props: {
    operation: string;
    key: string;
    storeStatusCode: number | null;
    cause?: unknown;
  }) {
    super(
      props.storeStatusCode === null
        ? `The object store could not be reached to ${props.operation} ${props.key}`
        : `The object store answered ${props.storeStatusCode} to ${props.operation} ${props.key}`,
      { cause: props.cause },
    );
    this.operation = props.operation;
    this.key = props.key;
    this.storeStatusCode = props.storeStatusCode;
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ArtifactCommentNotFoundError extends Error {
  override name = 'ArtifactCommentNotFoundError';
  readonly statusCode = 404;
  readonly code = 'ARTIFACT_COMMENT_NOT_FOUND';

  constructor() {
    super('No artifact or comment in this workspace matches that.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ArtifactNotFoundError extends Error {
  override name = 'ArtifactNotFoundError';
  readonly statusCode = 404;
  readonly code = 'ARTIFACT_NOT_FOUND';

  constructor() {
    super('No accepted artifact in this workspace matches that.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ArtifactLibrarySignInRequiredError extends Error {
  override name = 'ArtifactLibrarySignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to read artifacts.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ArtifactTextAnchorNotAllowedError extends Error {
  override name = 'ArtifactTextAnchorNotAllowedError';
  readonly statusCode = 400;
  readonly code = 'ARTIFACT_TEXT_ANCHOR_NOT_ALLOWED';

  constructor() {
    super(
      'A text anchor pins a comment to a passage of a document version. Comment on any other version with no anchor, or with an element anchor.',
    );
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ArtifactCommentSignInRequiredError extends Error {
  override name = 'ArtifactCommentSignInRequiredError';
  readonly statusCode = 401;
  readonly code = 'SIGN_IN_REQUIRED';

  constructor() {
    super('Sign in to Dash as a person to comment on an artifact.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class ArtifactVersionNotFoundError extends Error {
  override name = 'ArtifactVersionNotFoundError';
  readonly statusCode = 404;
  readonly code = 'ARTIFACT_VERSION_NOT_FOUND';

  constructor() {
    super('No accepted artifact version matches that.');
  }
}
