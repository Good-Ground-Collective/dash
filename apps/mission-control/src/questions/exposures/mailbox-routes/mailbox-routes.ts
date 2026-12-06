import {
  agentArtifact,
  agentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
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
  mailboxMissingSchema,
  mailboxResultsSchema,
  maxMailboxMessages,
} from '#src/questions/contracts/mailbox-batch.ts';
import { MailboxContentMissingError } from '#src/questions/errors.ts';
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
 * A full batch of the largest `agent.question` or `agent.artifact` the standards accept, plus headroom, so a valid
 * batch answers per-envelope results instead of a 413 from Fastify's 1 MiB default. A request body over
 * it is refused with a 413, which the mailbox senders answer by sending one envelope at a time.
 */
export const mailboxBatchBodyLimitBytes =
  maxMailboxMessages *
    Math.max(
      JsonSizeBound.maxBytes(agentQuestion.schema),
      JsonSizeBound.maxBytes(agentArtifact.schema),
    ) +
  batchHeadroomBytes;

/**
 * `POST /api/agents/:reporterName/mailbox`, for a service account key with `heartbeat:write`: a
 * forwarder delivers the envelopes of an agent's mailbox outbox, 1 to 100 at a time, and gets one
 * result per envelope in order. A bench key may deliver for any name and an agent key only for its
 * own, as for heartbeats.
 *
 * An `agent.artifact` names its content by hash, which the forwarder uploads first with
 * `PUT /api/agents/:reporterName/artifacts/:sha256`. When the batch needs content or an artifact
 * that has not arrived, the whole request answers 409 with the missing hashes and artifact ids, so
 * the forwarder keeps its files and sends the batch again.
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
    this.registerBatch(app);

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

  private registerBatch(app: ZodFastifyInstance): void {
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
          response: { 200: mailboxResultsSchema, 409: mailboxMissingSchema },
        },
      },
      async (request, reply) => {
        try {
          const results = await this.ingest.ingest({
            caller: this.authentication.caller(request),
            reporterName: request.params.reporterName,
            items: request.body.messages,
          });
          return reply.code(200).send({ results });
        } catch (error) {
          if (error instanceof MailboxContentMissingError) {
            return reply.code(409).send({
              statusCode: 409,
              code: 'ARTIFACT_CONTENT_MISSING',
              error: 'Conflict',
              message: error.message,
              hashes: error.hashes,
              artifactIds: error.artifactIds,
            });
          }
          throw error;
        }
      },
    );
  }
}
