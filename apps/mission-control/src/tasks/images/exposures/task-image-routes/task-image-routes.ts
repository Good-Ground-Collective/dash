import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  RawBodyScope,
  rawBodySchema,
} from '#src/platform/exposures/http/raw-body-scope.ts';
import { TaskMember } from '#src/tasks/exposures/task-routes/task-member.ts';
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
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const taskImageRoutesPropsSchema = z.object({
  images: z.custom<OwnedTaskImages>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

const uploadBodyLimitBytes = taskImageMaxBytes + taskImageUploadHeadroomBytes;

/**
 * `GET /api/tasks/:taskId/images/:sha256` gives a member of the workspace back the bytes of an image sent to one of its chats, with the image's own content type; a task of another workspace than their active one, an unknown image and an image of another chat all answer 404. Both answer 409 for a person with no active workspace. `PUT` on the same path, for a member: one raw PNG, JPEG or WebP image of at most 5 MiB for a chat of the workspace, whatever content type the request carries, since the image's own bytes say what it is. New images answer 201 and an image the task already holds answers 200, with the id a message names to attach it. An image that is too large, is not one of those types, or does not hash to the path answers 422 with the issue, and a request without a body reaches the handler as an empty buffer, which is refused the same way. Without artifact storage the route answers 503, another workspace's task answers 404, and a task that is not a chat or a chat that ended answers 409, as the chat routes do, as does `TASK_STARTER_LEFT` for someone other than the starter once the starter has left the workspace. Nothing is stored for any refusal.
 */
export class TaskImageRoutes {
  private readonly images: OwnedTaskImages;
  private readonly member: TaskMember;

  constructor(props: z.input<typeof taskImageRoutesPropsSchema>) {
    const parsed = taskImageRoutesPropsSchema.parse(props);
    this.images = parsed.images;
    this.member = new TaskMember(parsed);
  }

  /** Registers the `GET` on `app` itself, and the `PUT` in its own scope, whose only body parser keeps the bytes as a `Buffer` up to the cap and a little more, so an image slightly too large is refused with a reason instead of a bare 413. */
  register(app: ZodFastifyInstance): void {
    this.registerRead(app);
    RawBodyScope.register({
      app,
      contentType: '*',
      bodyLimitBytes: uploadBodyLimitBytes,
      routes: (scope) => {
        this.route(scope);
      },
    });
  }

  private registerRead(app: ZodFastifyInstance): void {
    app.get(
      '/api/tasks/:taskId/images/:sha256',
      { schema: { params: taskImageParamsSchema } },
      async (request, reply) => {
        const image = await this.images.read({
          ...(await this.member.of(request)),
          taskId: request.params.taskId,
          sha256: request.params.sha256,
        });
        return reply
          .type(image.mediaType)
          .header('cache-control', 'private, max-age=300')
          .send(Buffer.from(image.bytes));
      },
    );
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
          ...(await this.member.of(request)),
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
