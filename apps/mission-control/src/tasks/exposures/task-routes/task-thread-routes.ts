import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  createdTaskSchema,
  createTaskBodySchema,
  retryTaskBodySchema,
  taskParamsSchema,
  taskViewSchema,
  threadDetailSchema,
  threadListQuerySchema,
  threadListSchema,
  threadParamsSchema,
  threadSchema,
} from '#src/tasks/contracts/task-routes.ts';
import { TaskOwner } from '#src/tasks/exposures/task-routes/task-owner.ts';
import { TaskPresenter } from '#src/tasks/exposures/task-routes/task-presenter.ts';
import type { OwnedTaskThreads } from '#src/tasks/services/owned-task-threads/owned-task-threads.ts';
import type { TaskQueue } from '#src/tasks/services/task-queue/task-queue.ts';

const taskThreadRoutesPropsSchema = z.object({
  queue: z.custom<TaskQueue>(),
  threads: z.custom<OwnedTaskThreads>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * For the signed-in person: start a research task, read their threads, follow one up, mark it
 * answered, and cancel or retry a task. Every route is scoped to the person, so a bench, thread or
 * task that is not theirs answers 404.
 */
export class TaskThreadRoutes {
  private readonly queue: TaskQueue;
  private readonly threads: OwnedTaskThreads;
  private readonly owner: TaskOwner;

  constructor(props: z.input<typeof taskThreadRoutesPropsSchema>) {
    const parsed = taskThreadRoutesPropsSchema.parse(props);
    this.queue = parsed.queue;
    this.threads = parsed.threads;
    this.owner = new TaskOwner({ identity: parsed.identity });
  }

  register(app: ZodFastifyInstance): void {
    this.registerReads(app);
    this.registerThreadWrites(app);
    this.registerTaskWrites(app);
  }

  private registerReads(app: ZodFastifyInstance): void {
    app.get(
      '/api/tasks/threads',
      {
        schema: {
          querystring: threadListQuerySchema,
          response: { 200: threadListSchema },
        },
      },
      async (request) => {
        const listed = await this.threads.list({
          ownerUserId: await this.owner.of(request),
          status: request.query.status,
        });
        return {
          threads: listed.map(({ thread, latestTask }) => ({
            ...TaskPresenter.thread(thread),
            latestTask:
              latestTask === null ? null : TaskPresenter.task(latestTask),
          })),
        };
      },
    );

    app.get(
      '/api/tasks/threads/:threadId',
      {
        schema: {
          params: threadParamsSchema,
          response: { 200: threadDetailSchema },
        },
      },
      async (request) => {
        const { thread, tasks } = await this.threads.detail({
          ownerUserId: await this.owner.of(request),
          threadId: request.params.threadId,
        });
        return {
          thread: TaskPresenter.thread(thread),
          tasks: tasks.map((task) => TaskPresenter.task(task)),
        };
      },
    );
  }

  private registerThreadWrites(app: ZodFastifyInstance): void {
    app.post(
      '/api/tasks',
      {
        config: RouteWrites.browser(),
        schema: {
          body: createTaskBodySchema,
          response: { 201: createdTaskSchema },
        },
      },
      async (request, reply) => {
        const created = await this.queue.create({
          ownerUserId: await this.owner.of(request),
          ...request.body,
        });
        return reply.code(201).send({
          thread: TaskPresenter.thread(created.thread),
          task: TaskPresenter.task(created.task),
        });
      },
    );

    app.post(
      '/api/tasks/threads/:threadId/follow-ups',
      {
        config: RouteWrites.browser(),
        schema: {
          params: threadParamsSchema,
          body: createTaskBodySchema,
          response: { 201: taskViewSchema },
        },
      },
      async (request, reply) => {
        const task = await this.queue.followUp({
          ownerUserId: await this.owner.of(request),
          threadId: request.params.threadId,
          ...request.body,
        });
        return reply.code(201).send(TaskPresenter.task(task));
      },
    );

    app.post(
      '/api/tasks/threads/:threadId/answered',
      {
        config: RouteWrites.browser(),
        schema: {
          params: threadParamsSchema,
          response: { 200: threadSchema },
        },
      },
      async (request) =>
        TaskPresenter.thread(
          await this.queue.markAnswered({
            ownerUserId: await this.owner.of(request),
            threadId: request.params.threadId,
          }),
        ),
    );
  }

  private registerTaskWrites(app: ZodFastifyInstance): void {
    app.post(
      '/api/tasks/:taskId/cancel',
      {
        config: RouteWrites.browser(),
        schema: {
          params: taskParamsSchema,
          response: { 200: taskViewSchema },
        },
      },
      async (request) =>
        TaskPresenter.task(
          await this.queue.cancel({
            ownerUserId: await this.owner.of(request),
            taskId: request.params.taskId,
          }),
        ),
    );

    app.post(
      '/api/tasks/:taskId/retry',
      {
        config: RouteWrites.browser(),
        schema: {
          params: taskParamsSchema,
          body: retryTaskBodySchema,
          response: { 201: taskViewSchema },
        },
      },
      async (request, reply) => {
        const task = await this.queue.retry({
          ownerUserId: await this.owner.of(request),
          taskId: request.params.taskId,
          benchId: request.body?.benchId,
        });
        return reply.code(201).send(TaskPresenter.task(task));
      },
    );
  }
}
