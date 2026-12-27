import {
  taskAssigned,
  taskUpdate,
  taskResult,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  benchTaskLeaseBodySchema,
  benchTaskLeaseSchema,
  benchTaskOffersSchema,
  benchTaskParamsSchema,
  benchTasksParamsSchema,
} from '#src/tasks/contracts/bench-task-routes.ts';
import type { TaskLeaseGrant } from '#src/tasks/contracts/task-leases.ts';
import { TaskIdMismatchError } from '#src/tasks/errors.ts';
import { AuthorizedBench } from '#src/tasks/exposures/bench-task-routes/authorized-bench.ts';
import { BenchTaskMessages } from '#src/tasks/exposures/bench-task-routes/bench-task-messages.ts';
import type { BenchTaskQueue } from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';

const benchTaskRoutesPropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  queue: z.custom<BenchTaskQueue>(),
});

/**
 * The routes under `/api/benches/:benchId/tasks`, for the key of the bench whose service account is `:benchId` and that holds `bench:tasks`. A key without that scope, another bench's key and a person's session are refused with 403. Every call after the claim names the claim, so a bench that lost its lease gets 409 `TASK_LEASE_LOST` and cannot write to the task again.
 */
export class BenchTaskRoutes {
  private readonly authentication: AgentAuthentication;
  private readonly queue: BenchTaskQueue;

  constructor(props: z.input<typeof benchTaskRoutesPropsSchema>) {
    const parsed = benchTaskRoutesPropsSchema.parse(props);
    this.authentication = parsed.authentication;
    this.queue = parsed.queue;
  }

  register(app: ZodFastifyInstance): void {
    this.registerOffers(app);
    this.registerClaim(app);
    this.registerLease(app);
    this.registerUpdates(app);
    this.registerResult(app);
  }

  private registerOffers(app: ZodFastifyInstance): void {
    app.get(
      '/api/benches/:benchId/tasks',
      {
        onRequest: this.authentication.require('bench:tasks'),
        schema: {
          params: benchTasksParamsSchema,
          response: { 200: benchTaskOffersSchema },
        },
      },
      async (request) => {
        const { capacity, offers, held, chats } = await this.queue.offers({
          benchId: AuthorizedBench.idOf({
            authentication: this.authentication,
            request,
          }),
        });
        return {
          capacity,
          offers: offers.map((offer) => ({
            taskId: offer.taskId,
            queuedAt: offer.queuedAt.toISOString(),
          })),
          held,
          chats,
        };
      },
    );
  }

  private registerClaim(app: ZodFastifyInstance): void {
    app.post(
      '/api/benches/:benchId/tasks/:taskId/claim',
      {
        config: RouteWrites.machine(
          'A bench daemon claims a queued task with a bench:tasks API key.',
        ),
        onRequest: this.authentication.require('bench:tasks'),
        schema: {
          params: benchTaskParamsSchema,
          response: { 200: taskAssigned.schema },
        },
      },
      async (request) =>
        this.queue.claim({
          benchId: AuthorizedBench.idOf({
            authentication: this.authentication,
            request,
          }),
          taskId: request.params.taskId,
        }),
    );
  }

  private registerLease(app: ZodFastifyInstance): void {
    app.post(
      '/api/benches/:benchId/tasks/:taskId/lease',
      {
        config: RouteWrites.machine(
          'A bench daemon renews the lease of a task it holds with a bench:tasks API key.',
        ),
        onRequest: this.authentication.require('bench:tasks'),
        schema: {
          params: benchTaskParamsSchema,
          body: benchTaskLeaseBodySchema,
          response: { 200: benchTaskLeaseSchema },
        },
      },
      async (request) =>
        BenchTaskRoutes.toLeaseBody(
          await this.queue.renew({
            benchId: AuthorizedBench.idOf({
              authentication: this.authentication,
              request,
            }),
            taskId: request.params.taskId,
            claimId: request.body.claimId,
          }),
        ),
    );
  }

  private registerUpdates(app: ZodFastifyInstance): void {
    app.post(
      '/api/benches/:benchId/tasks/:taskId/updates',
      {
        config: RouteWrites.machine(
          'A bench daemon reports a task update with a bench:tasks API key.',
        ),
        onRequest: this.authentication.require('bench:tasks'),
        schema: {
          params: benchTaskParamsSchema,
          body: taskUpdate.schema,
          response: { 200: benchTaskLeaseSchema },
        },
      },
      async (request) => {
        const benchId = AuthorizedBench.idOf({
          authentication: this.authentication,
          request,
        });
        BenchTaskRoutes.checkEnvelopeNamesTask(
          request.params.taskId,
          request.body.payload.taskId,
        );
        return BenchTaskRoutes.toLeaseBody(
          await this.queue.update(
            BenchTaskMessages.update({ benchId, message: request.body }),
          ),
        );
      },
    );
  }

  private registerResult(app: ZodFastifyInstance): void {
    app.post(
      '/api/benches/:benchId/tasks/:taskId/result',
      {
        config: RouteWrites.machine(
          'A bench daemon reports how a task ended with a bench:tasks API key.',
        ),
        onRequest: this.authentication.require('bench:tasks'),
        schema: {
          params: benchTaskParamsSchema,
          body: taskResult.schema,
        },
      },
      async (request, reply) => {
        const benchId = AuthorizedBench.idOf({
          authentication: this.authentication,
          request,
        });
        BenchTaskRoutes.checkEnvelopeNamesTask(
          request.params.taskId,
          request.body.payload.taskId,
        );
        await this.queue.finish(
          BenchTaskMessages.finish({ benchId, message: request.body }),
        );
        return reply.code(204).send();
      },
    );
  }

  private static checkEnvelopeNamesTask(
    urlTaskId: string,
    bodyTaskId: string,
  ): void {
    if (urlTaskId !== bodyTaskId) {
      throw new TaskIdMismatchError({
        urlTaskId,
        bodyTaskId,
      });
    }
  }

  private static toLeaseBody(
    grant: TaskLeaseGrant,
  ): z.infer<typeof benchTaskLeaseSchema> {
    return {
      leaseExpiresAt: grant.leaseExpiresAt.toISOString(),
      cancelRequested: grant.cancelRequested,
      credentialsRevoked: grant.credentialsRevoked,
    };
  }
}
