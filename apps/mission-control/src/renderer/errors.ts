/** Fastify answers with `statusCode` and `code`. */
export class RenderNotFoundError extends Error {
  override name = 'RenderNotFoundError';
  readonly statusCode = 404;
  readonly code = 'RENDER_NOT_FOUND';

  constructor() {
    super('No render matches that.');
  }
}

/** Fastify answers with `statusCode` and `code`. */
export class RenderThumbnailInvalidError extends Error {
  override name = 'RenderThumbnailInvalidError';
  readonly statusCode = 422;
  readonly code = 'RENDER_THUMBNAIL_INVALID';

  constructor() {
    super('The thumbnail is not a PNG within the size limit.');
  }
}

/** The render workflows were activated before they were registered. */
export class RenderWorkflowsNotRegisteredError extends Error {
  override name = 'RenderWorkflowsNotRegisteredError';

  constructor() {
    super(
      'The artifact render workflows were not registered before activation',
    );
  }
}
