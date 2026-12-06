import { z } from 'zod';

import { agentHeartbeatParamsSchema } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import {
  missionStopAckResultSchema,
  missionStopAckSchema,
  missionStopsSchema,
} from '#src/missions/contracts/mission-stop.ts';
import type { MissionStopHandoff } from '#src/missions/services/mission-stop-handoff/mission-stop-handoff.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const missionStopRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  handoff: z.custom<MissionStopHandoff>(),
});

/**
 * For a service account key with `heartbeat:write`: `GET /api/agents/:reporterName/mailbox/stops`
 * answers the `agent.stop` requests people made from missions that key reported, a plain poll
 * that answers `{ stops: [] }` when there are none, and
 * `POST /api/agents/:reporterName/mailbox/stops/ack` acknowledges the ones the forwarder wrote to
 * the session's inbox. Stops are scoped to the key, not the name, and repeat until acknowledged.
 * A bench key may fetch for any name and an agent key only for its own.
 */
export class MissionStopRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly handoff: MissionStopHandoff;

  constructor(props: z.input<typeof missionStopRoutesPropsSchema>) {
    const parsed = missionStopRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.handoff = parsed.handoff;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/agents/:reporterName/mailbox/stops',
      {
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: agentHeartbeatParamsSchema,
          response: { 200: missionStopsSchema },
        },
      },
      async (request) => ({
        stops: await this.handoff.fetch({
          caller: this.authentication.caller(request),
          reporterName: request.params.reporterName,
        }),
      }),
    );

    app.post(
      '/api/agents/:reporterName/mailbox/stops/ack',
      {
        config: RouteWrites.machine(
          'An agent forwarder acknowledges the stops it collected with a heartbeat:write API key.',
        ),
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: agentHeartbeatParamsSchema,
          body: missionStopAckSchema,
          response: { 200: missionStopAckResultSchema },
        },
      },
      async (request) =>
        this.handoff.acknowledge({
          caller: this.authentication.caller(request),
          reporterName: request.params.reporterName,
          stopIds: request.body.stopIds,
        }),
    );
  }
}
