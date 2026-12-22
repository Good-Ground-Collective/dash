import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import { BenchCallers } from '#src/benches/services/bench-callers/bench-callers.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { benchTasksParamsSchema } from '#src/tasks/contracts/bench-task-routes.ts';
import {
  benchTaskImageParamsSchema,
  benchTaskImageQuerySchema,
} from '#src/tasks/images/contracts/task-images.ts';
import type { BenchTaskImages } from '#src/tasks/images/services/bench-task-images/bench-task-images.ts';

const benchTaskImageRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  images: z.custom<BenchTaskImages>(),
});

/**
 * `GET /api/benches/:benchId/tasks/:taskId/images/:sha256?claimId=`, for the key of the bench that holds the task with `bench:tasks`: it streams the bytes of an image the owner attached, with the image's own content type. A bench that does not hold the task under that claim, and an image the task does not have, both answer 404.
 */
export class BenchTaskImageRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly images: BenchTaskImages;

  constructor(props: z.input<typeof benchTaskImageRoutesPropsSchema>) {
    const parsed = benchTaskImageRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.images = parsed.images;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/benches/:benchId/tasks/:taskId/images/:sha256',
      {
        onRequest: this.authentication.require('bench:tasks'),
        schema: {
          params: benchTaskImageParamsSchema,
          querystring: benchTaskImageQuerySchema,
        },
      },
      async (request, reply) => {
        const image = await this.images.read({
          benchId: this.authorizedBenchId(request),
          taskId: request.params.taskId,
          claimId: request.query.claimId,
          sha256: request.params.sha256,
        });
        return reply
          .type(image.mediaType)
          .header('cache-control', 'private, no-store')
          .send(Buffer.from(image.bytes));
      },
    );
  }

  private authorizedBenchId(request: FastifyRequest): string {
    const caller = this.authentication.caller(request);
    const { benchId } = benchTasksParamsSchema.parse(request.params);
    BenchCallers.checkIsBenchAccount({ caller, benchId });
    return benchId;
  }
}
