import { agentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { agentHeartbeatParamsSchema } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { JsonSizeBound } from '#src/platform/services/json-size-bound/json-size-bound.ts';
import {
  mailboxBatchSchema,
  mailboxResultsSchema,
  maxMailboxMessages,
} from '#src/questions/contracts/mailbox-batch.ts';
import type { AgentQuestionIngest } from '#src/questions/services/agent-question-ingest/agent-question-ingest.ts';

const mailboxRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  ingest: z.custom<AgentQuestionIngest>(),
});

/** Room for the batch's own wrapper and for envelopes of kinds this route turns away, which carry whatever size their senders chose. */
const batchHeadroomBytes = 1024 * 1024;

/**
 * A full batch of the largest `agent.question` the standards accept, plus headroom, so a valid
 * batch answers per-envelope results instead of a 413 from Fastify's 1 MiB default.
 */
const batchBodyLimitBytes =
  maxMailboxMessages * JsonSizeBound.maxBytes(agentQuestion.schema) +
  batchHeadroomBytes;

/**
 * `POST /api/agents/:reporterName/mailbox`, for a service account key with `heartbeat:write`: a
 * forwarder delivers the envelopes of an agent's mailbox outbox, 1 to 100 at a time, and gets one
 * result per envelope in order. A bench key may deliver for any name and an agent key only for its
 * own, as for heartbeats.
 */
export class MailboxRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly ingest: AgentQuestionIngest;

  constructor(props: z.input<typeof mailboxRoutesPropsSchema>) {
    const parsed = mailboxRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.ingest = parsed.ingest;
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/api/agents/:reporterName/mailbox',
      {
        bodyLimit: batchBodyLimitBytes,
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: agentHeartbeatParamsSchema,
          body: mailboxBatchSchema,
          response: { 200: mailboxResultsSchema },
        },
      },
      async (request) => ({
        results: await this.ingest.ingest({
          caller: this.authentication.caller(request),
          reporterName: request.params.reporterName,
          items: request.body.messages,
        }),
      }),
    );
  }
}
