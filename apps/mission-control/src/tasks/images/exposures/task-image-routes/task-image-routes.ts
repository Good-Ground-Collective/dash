import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  RawBodyScope,
  rawBodySchema,
} from '#src/platform/exposures/http/raw-body-scope.ts';
import { TaskOwner } from '#src/tasks/exposures/task-routes/task-owner.ts';
import {
  taskImageParamsSchema,
  taskImageRefusedSchema,
  taskImageStoredSchema,
} from '#src/tasks/images/contracts/task-image-routes.ts';
import {
  taskImageMaxBytes,
  taskImageUploadHeadroomBytes,
} from '#src/tasks/images/definitions/task-image-limits/task-image-limits.ts';
import type { OwnedTaskImages } from '#src/tasks/images/services/owned-task-images/owned-task-images.ts';

const taskImageRoutesPropsSchema = z.object({
  images: z.custom<OwnedTaskImages>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

const uploadBodyLimitBytes = taskImageMaxBytes + taskImageUploadHeadroomBytes;

/**
 * `PUT /api/tasks/:taskId/images/:sha256`, for the signed-in person: one raw PNG, JPEG or WebP image of at most 5 MiB for a chat of theirs, whatever content type the request carries, since the image's own bytes say what it is. New images answer 201 and an image the task already holds answers 200, with the id a message names to attach it. An image that is too large, is not one of those types, or does not hash to the path answers 422 with the issue, and a request without a body reaches the handler as an empty buffer, which is refused the same way. Without artifact storage the route answers 503, another person's task answers 404, and a task that is not a chat or a chat that ended answers 409, as the chat routes do. Nothing is stored for any refusal.
 */
export class TaskImageRoutes {
  private readonly images: OwnedTaskImages;
  private readonly owner: TaskOwner;

  constructor(props: z.input<typeof taskImageRoutesPropsSchema>) {
    const parsed = taskImageRoutesPropsSchema.parse(props);
    this.images = parsed.images;
    this.owner = new TaskOwner({ identity: parsed.identity });
  }

  /** Registers the route in its own scope, whose only body parser keeps the bytes as a `Buffer` up to the cap and a little more, so an image slightly too large is refused with a reason instead of a bare 413. */
  register(app: ZodFastifyInstance): void {
    RawBodyScope.register({
      app,
      contentType: '*',
      bodyLimitBytes: uploadBodyLimitBytes,
      routes: (scope) => {
        this.route(scope);
      },
    });
  }

  private route(scope: ZodFastifyInstance): void {
    scope.put(
      '/api/tasks/:taskId/images/:sha256',
      {
        config: RouteWrites.browser({ rawBody: true }),
        bodyLimit: uploadBodyLimitBytes,
        schema: {
          params: taskImageParamsSchema,
          body: rawBodySchema,
          response: {
            200: taskImageStoredSchema,
            201: taskImageStoredSchema,
            422: taskImageRefusedSchema,
          },
        },
      },
      async (request, reply) => {
        const result = await this.images.upload({
          ownerUserId: await this.owner.of(request),
          taskId: request.params.taskId,
          sha256: request.params.sha256,
          body: request.body,
        });
        if (result.outcome === 'refused') {
          return reply
            .code(422)
            .send({ issue: result.issue, message: result.message });
        }
        const { image } = result;
        return reply.code(result.outcome === 'created' ? 201 : 200).send({
          id: image.sha256,
          sha256: image.sha256,
          bytes: image.bytes,
          mediaType: image.mediaType,
        });
      },
    );
  }
}
