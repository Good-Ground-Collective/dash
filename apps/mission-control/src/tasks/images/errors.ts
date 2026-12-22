/** An image was sent while artifact storage is not configured. Fastify answers with `statusCode` and `code`. */
export class TaskImagesUnavailableError extends Error {
  override name = 'TaskImagesUnavailableError';
  readonly statusCode = 503;
  readonly code = 'TASK_IMAGES_UNAVAILABLE';

  constructor() {
    super(
      'Images cannot be sent because this Dash has no artifact storage configured.',
    );
  }
}

/** A message named more images than it may carry, or an image the person did not upload for this task. Fastify answers with `statusCode` and `code`. */
export class TaskImageRefusedError extends Error {
  override name = 'TaskImageRefusedError';
  readonly statusCode = 422;
  readonly code = 'TASK_IMAGE_REFUSED';

  constructor(props: { reason: string }) {
    super(props.reason);
  }
}

/** The bench asked for an image that the task it holds does not have, or for a task it does not hold. Fastify answers with `statusCode` and `code`. */
export class TaskImageNotFoundError extends Error {
  override name = 'TaskImageNotFoundError';
  readonly statusCode = 404;
  readonly code = 'TASK_IMAGE_NOT_FOUND';

  constructor(props: { sha256: string }) {
    super(`No image is called “${props.sha256}” on this task.`);
  }
}
