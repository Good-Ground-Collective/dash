import { benchConfig } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import {
  benchConfigParamsSchema,
  benchConfigQuerySchema,
} from '#src/benches/contracts/bench-config.ts';
import type { BenchConfigPulls } from '#src/benches/services/bench-config-pulls/bench-config-pulls.ts';
import { EntityTag } from '#src/benches/services/entity-tag/entity-tag.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const benchConfigRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  pulls: z.custom<BenchConfigPulls>(),
});

/**
 * `GET /api/benches/:benchId/config?os=darwin|linux`, for that bench's own key and no other: the
 * `bench.config` its daemon watches by. The daemon asks again every 60 seconds with the `ETag` it
 * last got in `If-None-Match`, and an unchanged config answers 304 with no body. The `ETag` covers
 * the payload only, since each message carries a new id and time.
 */
export class BenchConfigRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly pulls: BenchConfigPulls;

  constructor(props: z.input<typeof benchConfigRoutesPropsSchema>) {
    const parsed = benchConfigRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.pulls = parsed.pulls;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/benches/:benchId/config',
      {
        onRequest: this.authentication.requireKey(),
        schema: {
          params: benchConfigParamsSchema,
          querystring: benchConfigQuerySchema,
          response: { 200: benchConfig.schema, 304: z.null() },
        },
      },
      async (request, reply) => {
        const message = await this.pulls.pull({
          caller: this.authentication.caller(request),
          benchId: request.params.benchId,
          os: request.query.os,
        });
        const tag = EntityTag.of(message.payload);

        reply.header('etag', tag);
        reply.header('cache-control', 'private, no-cache');
        if (
          EntityTag.matches({ header: request.headers['if-none-match'], tag })
        ) {
          return reply.code(304).send(null);
        }
        return message;
      },
    );
  }
}
