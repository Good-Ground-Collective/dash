import {
  MissionScopeKey,
  missionMemory,
  missionScopeKindSchema,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { agentHeartbeatParamsSchema } from '#src/agents/contracts/agent-heartbeat.ts';
import { AgentReporterGuard } from '#src/agents/services/agent-reporter-guard/agent-reporter-guard.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { EntityTag } from '#src/benches/services/entity-tag/entity-tag.ts';
import {
  MissionMemoryOwnerNotFoundError,
  MissionMemoryScopeInvalidError,
} from '#src/memory/errors.ts';
import type { MissionRecall } from '#src/memory/services/mission-recall/mission-recall.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const missionMemoryRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  recall: z.custom<MissionRecall>(),
});

const missionMemoryQuerySchema = z.object({
  repository: z
    .string()
    .default('')
    .describe(
      'The `owner/name` of the session’s checkout, or empty when it has none.',
    ),
  kind: missionScopeKindSchema,
  id: z
    .string()
    .min(1)
    .describe(
      'The mission’s scope id, as `flight-rules mission start` recorded it.',
    ),
});

/**
 * `GET /api/agents/:reporterName/missions/memory?repository=&kind=&id=`, for a key with
 * `heartbeat:write`: the recall set of one epic or initiative of the key owner, placed by the objectives of
 * the key's workspace, as a `mission-memory`. The answer carries an `ETag`, and one sent back in `If-None-Match` answers 304
 * while no note, replacement, edit or open or closed state changed. It answers 400 when `kind` or
 * `id` is missing or names nothing, and 403 for an agent key asking as another name.
 */
export class MissionMemoryRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly recall: MissionRecall;

  constructor(input: z.input<typeof missionMemoryRoutesPropsSchema>) {
    const props = missionMemoryRoutesPropsSchema.parse(input);
    this.authentication = props.authentication;
    this.principals = props.principals;
    this.recall = props.recall;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/agents/:reporterName/missions/memory',
      {
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: agentHeartbeatParamsSchema,
          querystring: missionMemoryQuerySchema,
          response: { 200: missionMemory.schema, 304: z.null() },
        },
      },
      async (request, reply) => {
        const caller = this.authentication.caller(request);
        AgentReporterGuard.check({
          caller,
          reporterName: request.params.reporterName,
        });
        const scope = MissionScopeKey.of(request.query);
        if (scope === null) {
          throw new MissionMemoryScopeInvalidError();
        }
        const principal = await this.principals.find({
          id: caller.principalId,
        });
        if (principal === null) {
          throw new MissionMemoryOwnerNotFoundError();
        }

        const memory = await this.recall.recall({
          ownerUserId: principal.ownerUserId,
          workspaceId: principal.workspaceId,
          scope,
        });
        const tag = EntityTag.of(z.json().parse(memory));

        reply.header('etag', tag);
        reply.header('cache-control', 'private, no-cache');
        if (
          EntityTag.matches({ header: request.headers['if-none-match'], tag })
        ) {
          return reply.code(304).send(null);
        }
        return memory;
      },
    );
  }
}
