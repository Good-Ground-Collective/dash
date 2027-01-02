import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import { AgentMismatchError } from '#src/agents/errors.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import { EntityTag } from '#src/benches/services/entity-tag/entity-tag.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  type Presence,
  presenceReporterParamsSchema,
  presenceSchema,
  presenceUpdateSchema,
} from '#src/presence/contracts/presence.ts';

const presenceRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
});

const everyoneIsAway: Presence = { away: true, updatedAt: null };
const everyoneIsAwayTag = EntityTag.of(everyoneIsAway);

/**
 * The away check, which older hooks and bench daemons still make to decide whether a question
 * goes to Dash. Everyone is away: `GET` and `PUT /api/agents/:reporterName/presence`, for a key
 * with `heartbeat:write`, always answer so, and the `PUT` stores nothing, whatever it asks for.
 * Those clients cache the last answer without checking its age, so a missing route would leave
 * them on it for good. The `GET` carries an `ETag`, and one sent back in `If-None-Match` answers
 * 304.
 */
export class PresenceRoutes {
  private readonly authentication: AgentAuthentication;

  constructor(input: z.input<typeof presenceRoutesPropsSchema>) {
    this.authentication = presenceRoutesPropsSchema.parse(input).authentication;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/agents/:reporterName/presence',
      {
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: presenceReporterParamsSchema,
          response: { 200: presenceSchema, 304: z.null() },
        },
      },
      async (request, reply) => {
        this.assertReportsAs(request, request.params.reporterName);

        reply.header('etag', everyoneIsAwayTag);
        reply.header('cache-control', 'private, no-cache');
        if (
          EntityTag.matches({
            header: request.headers['if-none-match'],
            tag: everyoneIsAwayTag,
          })
        ) {
          return reply.code(304).send(null);
        }
        return everyoneIsAway;
      },
    );

    app.put(
      '/api/agents/:reporterName/presence',
      {
        config: RouteWrites.machine(
          "An older agent forwarder sends I'm away with a heartbeat:write API key.",
        ),
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: presenceReporterParamsSchema,
          body: presenceUpdateSchema,
          response: { 200: presenceSchema },
        },
      },
      async (request) => {
        this.assertReportsAs(request, request.params.reporterName);
        return everyoneIsAway;
      },
    );
  }

  private assertReportsAs(request: FastifyRequest, reporterName: string): void {
    const { account } = this.authentication.caller(request);
    if (account.kind === 'agent' && account.agentName !== reporterName) {
      throw new AgentMismatchError({
        own: account.agentName,
        named: reporterName,
      });
    }
  }
}
