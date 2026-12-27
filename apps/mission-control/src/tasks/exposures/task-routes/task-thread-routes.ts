import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import {
  createdTaskSchema,
  createTaskBodySchema,
  followUpTaskBodySchema,
  retryTaskBodySchema,
  taskParamsSchema,
  type TaskView,
  taskViewSchema,
  threadDetailSchema,
  threadListQuerySchema,
  threadListSchema,
  threadParamsSchema,
  threadSchema,
} from '#src/tasks/contracts/task-routes.ts';
import { TaskMember } from '#src/tasks/exposures/task-routes/task-member.ts';
import { TaskPresenter } from '#src/tasks/exposures/task-routes/task-presenter.ts';
import { TaskViewer } from '#src/tasks/exposures/task-routes/task-viewer.ts';
import type { TaskViewFactsLookup } from '#src/tasks/services/task-view-facts-lookup/task-view-facts-lookup.ts';
import type { OwnedTaskThreads } from '#src/tasks/services/owned-task-threads/owned-task-threads.ts';
import type { TaskQueue } from '#src/tasks/services/task-queue/task-queue.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const taskThreadRoutesPropsSchema = z.object({
  queue: z.custom<TaskQueue>(),
  threads: z.custom<OwnedTaskThreads>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  factsLookup: z.custom<TaskViewFactsLookup>(),
});

/**
 * For the signed-in person: start a research task, read the threads of their active workspace,
 * follow one up, mark it answered, and cancel or retry a task, whoever started it. A thread or task
 * of another workspace answers 404, and a person with no active workspace gets 409. Cancelling a
 * task one started works from any workspace and with none, so a person can always stop their own
 * work. Following up or retrying someone else's work after they left the workspace answers 409
 * `TASK_STARTER_LEFT`. Starting, following up and retrying run on a bench of the workspace, and any
 * other bench answers 404. A Personal bench that the thread's starter did not pair answers 409
 * `TASK_BENCH_PERSONAL`.
 */
export class TaskThreadRoutes {
  private readonly queue: TaskQueue;
  private readonly threads: OwnedTaskThreads;
  private readonly viewer: TaskViewer;
  private readonly member: TaskMember;
  private readonly factsLookup: TaskViewFactsLookup;

  constructor(props: z.input<typeof taskThreadRoutesPropsSchema>) {
    const parsed = taskThreadRoutesPropsSchema.parse(props);
    this.queue = parsed.queue;
    this.threads = parsed.threads;
    this.viewer = new TaskViewer(parsed);
    this.member = new TaskMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
    this.factsLookup = parsed.factsLookup;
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
          ...(await this.member.of(request)),
          status: request.query.status,
        });
        const facts = await this.factsLookup.of({
          tasks: listed.map((item) => item.latestTask),
        });
        return {
          threads: listed.map((item) =>
            TaskPresenter.threadSummary({ ...item, facts }),
          ),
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
          ...(await this.member.of(request)),
          threadId: request.params.threadId,
        });
        const facts = await this.factsLookup.of({ tasks });
        return {
          thread: TaskPresenter.thread(thread),
          tasks: tasks.map((task) => TaskPresenter.task(task, facts)),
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
        const member = await this.member.of(request);
        const created = await this.queue.create({
          ...request.body,
          ...member,
        });
        return reply.code(201).send({
          thread: TaskPresenter.thread(created.thread),
          task: await this.view(created.task),
        });
      },
    );

    app.post(
      '/api/tasks/threads/:threadId/follow-ups',
      {
        config: RouteWrites.browser(),
        schema: {
          params: threadParamsSchema,
          body: followUpTaskBodySchema,
          response: { 201: taskViewSchema },
        },
      },
      async (request, reply) => {
        const member = await this.member.of(request);
        const task = await this.queue.followUp({
          ...request.body,
          ...member,
          threadId: request.params.threadId,
        });
        return reply.code(201).send(await this.view(task));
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
            ...(await this.member.of(request)),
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
      async (request) => {
        const task = await this.queue.cancel({
          ...(await this.viewer.of(request)),
          taskId: request.params.taskId,
        });
        return this.view(task);
      },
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
        const member = await this.member.of(request);
        const task = await this.queue.retry({
          ...member,
          taskId: request.params.taskId,
          benchId: request.body?.benchId,
          agentId: request.body?.agentId,
        });
        return reply.code(201).send(await this.view(task));
      },
    );
  }

  private async view(task: Task): Promise<TaskView> {
    const facts = await this.factsLookup.of({ tasks: [task] });
    return TaskPresenter.task(task, facts);
  }
}
