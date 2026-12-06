/** Fastify answers with `statusCode` and `code`. */
export class ArtifactNotFoundError extends Error {
  override name = 'ArtifactNotFoundError';
  readonly statusCode = 404;
  readonly code = 'ARTIFACT_NOT_FOUND';

  constructor() {
    super('No artifact matches that.');
  }
}

/** Mission Control or the bucket could not answer, so nothing can be said about the artifact. Fastify answers with `statusCode` and `code`. */
export class ArtifactUnavailableError extends Error {
  override name = 'ArtifactUnavailableError';
  readonly statusCode = 502;
  readonly code = 'ARTIFACT_UNAVAILABLE';

  constructor(props: { source: string; cause?: unknown }) {
    super(`The ${props.source} could not answer.`, { cause: props.cause });
  }
}
