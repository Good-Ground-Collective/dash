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

/** A message named more images than it may carry, or an image that was not uploaded for this chat. Fastify answers with `statusCode` and `code`. */
export class TaskImageRefusedError extends Error {
  override name = 'TaskImageRefusedError';
  readonly statusCode = 422;
  readonly code = 'TASK_IMAGE_REFUSED';

  constructor(props: { reason: string }) {
    super(props.reason);
  }
}

/** An image that was asked for is not there to give: the bench looked one up on a task it does not hold, or that the task it holds does not have, or a member read one with `GET /api/tasks/:taskId/images/:sha256` that is not stored for a task of their workspace. Fastify answers with `statusCode` and `code`. */
export class TaskImageNotFoundError extends Error {
  override name = 'TaskImageNotFoundError';
  readonly statusCode = 404;
  readonly code = 'TASK_IMAGE_NOT_FOUND';

  constructor(props: { sha256: string }) {
    super(`No image is called “${props.sha256}” on this task.`);
  }
}
