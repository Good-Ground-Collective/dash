import { z } from 'zod';

import { agentHeartbeatParamsSchema } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import {
  agentInboxAckResultSchema,
  agentInboxAckSchema,
  agentInboxSchema,
} from '#src/questions/contracts/agent-inbox.ts';
import type { AgentInbox } from '#src/questions/services/agent-inbox/agent-inbox.ts';

const inboxRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  inbox: z.custom<AgentInbox>(),
});

/**
 * `GET /api/agents/:reporterName/inbox`, for a service account key with `heartbeat:write`: a forwarder
 * fetches everything waiting for the agents of its key's principal, up to 100 items oldest first, each
 * an envelope with the session and file name to write it under. `POST /api/agents/:reporterName/inbox/ack`
 * marks what the forwarder has written as delivered. Items are scoped to the key, not the name, and repeat
 * until acknowledged. A bench key may fetch for any name and an agent key only for its own, as for heartbeats.
 */
export class InboxRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly inbox: AgentInbox;

  constructor(props: z.input<typeof inboxRoutesPropsSchema>) {
    const parsed = inboxRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.inbox = parsed.inbox;
  }

  register(app: ZodFastifyInstance): void {
    app.get(
      '/api/agents/:reporterName/inbox',
      {
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: agentHeartbeatParamsSchema,
          response: { 200: agentInboxSchema },
        },
      },
      async (request) => ({
        items: await this.inbox.fetch({
          caller: this.authentication.caller(request),
          reporterName: request.params.reporterName,
        }),
      }),
    );

    app.post(
      '/api/agents/:reporterName/inbox/ack',
      {
        config: RouteWrites.machine(
          'An agent forwarder carries its inbox with a heartbeat:write API key.',
        ),
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: agentHeartbeatParamsSchema,
          body: agentInboxAckSchema,
          response: { 200: agentInboxAckResultSchema },
        },
      },
      async (request) =>
        this.inbox.acknowledge({
          caller: this.authentication.caller(request),
          reporterName: request.params.reporterName,
          ids: request.body.ids,
        }),
    );
  }
}
