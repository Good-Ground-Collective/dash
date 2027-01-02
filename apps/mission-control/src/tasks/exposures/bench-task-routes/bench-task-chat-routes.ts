import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import { benchTaskParamsSchema } from '#src/tasks/contracts/bench-task-routes.ts';
import {
  benchChatAckBodySchema,
  benchChatDeltaBodySchema,
  benchChatMessagesQuerySchema,
  benchChatMessagesSchema,
  benchChatSessionOptionsBodySchema,
  benchChatTranscriptBodySchema,
} from '#src/tasks/contracts/task-chat-routes.ts';
import { AuthorizedBench } from '#src/tasks/exposures/bench-task-routes/authorized-bench.ts';
import type { BenchTaskChat } from '#src/tasks/chat/services/bench-task-chat/bench-task-chat.ts';
import { sessionOptionsBodyLimitBytes } from '#src/tasks/definitions/session-options/session-option-limits.ts';

const benchTaskChatRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  chat: z.custom<BenchTaskChat>(),
});

/**
 * The chat routes under `/api/benches/:benchId/tasks/:taskId`, for the key of the bench that holds the chat with `bench:tasks`. The bench reads the messages sent to the chat and acknowledges them once it has handed them to the agent, stores the agent's finished lines, streams the text it is writing, and reports the models and commands the chat can use. Each call names the claim, so a bench that lost its lease gets 409 `TASK_LEASE_LOST`, and a task that is not a chat gets 409 `TASK_NOT_CHAT`. A report of models and commands with more entries or longer text than its body allows gets 400, and one whose body is over 512 KiB gets 413.
 */
export class BenchTaskChatRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly chat: BenchTaskChat;

  constructor(props: z.input<typeof benchTaskChatRoutesPropsSchema>) {
    const parsed = benchTaskChatRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.chat = parsed.chat;
  }

  register(app: ZodFastifyInstance): void {
    this.registerMessages(app);
    this.registerAcknowledgements(app);
    this.registerTranscript(app);
    this.registerSessionOptions(app);
  }

  private registerMessages(app: ZodFastifyInstance): void {
    app.get(
      '/api/benches/:benchId/tasks/:taskId/messages',
      {
        onRequest: this.authentication.require('bench:tasks'),
        schema: {
          params: benchTaskParamsSchema,
          querystring: benchChatMessagesQuerySchema,
          response: { 200: benchChatMessagesSchema },
        },
      },
      async (request) => {
        const { messages, interrupt, control } = await this.chat.serve({
          ...AuthorizedBench.of({
            authentication: this.authentication,
            request,
          }),
          taskId: request.params.taskId,
          claimId: request.query.claimId,
          take: request.query.take,
        });
        return {
          messages: messages.map((message) => ({
            id: message.id,
            seq: message.seq,
            text: message.text,
            imageIds: message.imageIds,
            createdAt: message.createdAt.toISOString(),
            sendNow: message.sendNow,
            settings: message.settings ?? undefined,
          })),
          interrupt,
          control,
        };
      },
    );
  }

  private registerAcknowledgements(app: ZodFastifyInstance): void {
    app.post(
      '/api/benches/:benchId/tasks/:taskId/messages/ack',
      {
        config: RouteWrites.machine(
          'A bench daemon acknowledges the owner messages it handed to a chat with a bench:tasks API key.',
        ),
        onRequest: this.authentication.require('bench:tasks'),
        schema: {
          params: benchTaskParamsSchema,
          body: benchChatAckBodySchema,
        },
      },
      async (request, reply) => {
        await this.chat.acknowledge({
          ...AuthorizedBench.of({
            authentication: this.authentication,
            request,
          }),
          taskId: request.params.taskId,
          claimId: request.body.claimId,
          messageIds: request.body.messageIds,
        });
        return reply.code(204).send();
      },
    );
  }

  private registerTranscript(app: ZodFastifyInstance): void {
    app.post(
      '/api/benches/:benchId/tasks/:taskId/transcript',
      {
        config: RouteWrites.machine(
          "A bench daemon stores a chat's finished lines with a bench:tasks API key.",
        ),
        onRequest: this.authentication.require('bench:tasks'),
        schema: {
          params: benchTaskParamsSchema,
          body: benchChatTranscriptBodySchema,
        },
      },
      async (request, reply) => {
        await this.chat.storeEntries({
          ...AuthorizedBench.of({
            authentication: this.authentication,
            request,
          }),
          taskId: request.params.taskId,
          claimId: request.body.claimId,
          entries: request.body.entries,
        });
        return reply.code(204).send();
      },
    );

    app.post(
      '/api/benches/:benchId/tasks/:taskId/deltas',
      {
        config: RouteWrites.machine(
          'A bench daemon streams the text a chat agent is writing with a bench:tasks API key.',
        ),
        onRequest: this.authentication.require('bench:tasks'),
        schema: {
          params: benchTaskParamsSchema,
          body: benchChatDeltaBodySchema,
        },
      },
      async (request, reply) => {
        await this.chat.publishDelta({
          ...AuthorizedBench.of({
            authentication: this.authentication,
            request,
          }),
          taskId: request.params.taskId,
          claimId: request.body.claimId,
          text: request.body.text,
        });
        return reply.code(204).send();
      },
    );
  }

  private registerSessionOptions(app: ZodFastifyInstance): void {
    app.put(
      '/api/benches/:benchId/tasks/:taskId/session-options',
      {
        bodyLimit: sessionOptionsBodyLimitBytes,
        config: RouteWrites.machine(
          "A bench daemon reports a chat's models and commands with a bench:tasks API key.",
        ),
        onRequest: this.authentication.require('bench:tasks'),
        schema: {
          params: benchTaskParamsSchema,
          body: benchChatSessionOptionsBodySchema,
        },
      },
      async (request, reply) => {
        const { claimId, ...options } = request.body;
        await this.chat.reportSessionOptions({
          ...AuthorizedBench.of({
            authentication: this.authentication,
            request,
          }),
          taskId: request.params.taskId,
          claimId,
          options,
        });
        return reply.code(204).send();
      },
    );
  }
}
