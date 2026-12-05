import { agentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { agentHeartbeatParamsSchema } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { JsonSizeBound } from '#src/platform/services/json-size-bound/json-size-bound.ts';
import {
  agentAnswerAckResultSchema,
  agentAnswerAckSchema,
  agentAnswersSchema,
} from '#src/questions/contracts/agent-answer-handoff.ts';
import {
  mailboxBatchSchema,
  mailboxResultsSchema,
  maxMailboxMessages,
} from '#src/questions/contracts/mailbox-batch.ts';
import type { AgentAnswerHandoff } from '#src/questions/services/agent-answer-handoff/agent-answer-handoff.ts';
import type { AgentQuestionIngest } from '#src/questions/services/agent-question-ingest/agent-question-ingest.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';

const mailboxRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  ingest: z.custom<AgentQuestionIngest>(),
  handoff: z.custom<AgentAnswerHandoff>(),
});

/** Room for the batch's own wrapper and for envelopes of kinds this route turns away, which carry whatever size their senders chose. */
const batchHeadroomBytes = 1024 * 1024;

/**
 * A full batch of the largest `agent.question` the standards accept, plus headroom, so a valid
 * batch answers per-envelope results instead of a 413 from Fastify's 1 MiB default. A request body over
 * it is refused with a 413, which the mailbox senders answer by sending one envelope at a time.
 */
export const mailboxBatchBodyLimitBytes =
  maxMailboxMessages * JsonSizeBound.maxBytes(agentQuestion.schema) +
  batchHeadroomBytes;

/**
 * `POST /api/agents/:reporterName/mailbox`, for a service account key with `heartbeat:write`: a
 * forwarder delivers the envelopes of an agent's mailbox outbox, 1 to 100 at a time, and gets one
 * result per envelope in order. A bench key may deliver for any name and an agent key only for its
 * own, as for heartbeats.
 *
 * The same key fetches the answers people gave in Dash with `GET /api/agents/:reporterName/mailbox/answers`,
 * a plain poll that answers `{ answers: [] }` when there are none, and acknowledges the ones it
 * wrote to the agent's inbox with `POST /api/agents/:reporterName/mailbox/answers/ack`. Answers are
 * scoped to the key, not the name, and repeat until acknowledged.
 */
export class MailboxRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly ingest: AgentQuestionIngest;
  private readonly handoff: AgentAnswerHandoff;

  constructor(props: z.input<typeof mailboxRoutesPropsSchema>) {
    const parsed = mailboxRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.ingest = parsed.ingest;
    this.handoff = parsed.handoff;
  }

  register(app: ZodFastifyInstance): void {
    app.post(
      '/api/agents/:reporterName/mailbox',
      {
        config: RouteWrites.machine(
          'An agent forwarder carries its mailbox with a heartbeat:write API key.',
        ),
        bodyLimit: mailboxBatchBodyLimitBytes,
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

    app.get(
      '/api/agents/:reporterName/mailbox/answers',
      {
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: agentHeartbeatParamsSchema,
          response: { 200: agentAnswersSchema },
        },
      },
      async (request) => ({
        answers: await this.handoff.fetch({
          caller: this.authentication.caller(request),
          reporterName: request.params.reporterName,
        }),
      }),
    );

    app.post(
      '/api/agents/:reporterName/mailbox/answers/ack',
      {
        config: RouteWrites.machine(
          'An agent forwarder carries its mailbox with a heartbeat:write API key.',
        ),
        onRequest: this.authentication.require('heartbeat:write'),
        schema: {
          params: agentHeartbeatParamsSchema,
          body: agentAnswerAckSchema,
          response: { 200: agentAnswerAckResultSchema },
        },
      },
      async (request) =>
        this.handoff.acknowledge({
          caller: this.authentication.caller(request),
          reporterName: request.params.reporterName,
          questionIds: request.body.questionIds,
        }),
    );
  }
}
