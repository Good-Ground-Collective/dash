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
import { TaskOwner } from '#src/tasks/exposures/task-routes/task-owner.ts';
import { TaskPresenter } from '#src/tasks/exposures/task-routes/task-presenter.ts';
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
 * For the signed-in person: start a research task, read their threads, follow one up, mark it
 * answered, and cancel or retry a task. Every route is scoped to the person, so a thread or task
 * that is not theirs answers 404. Starting, following up and retrying run on a bench they paired in
 * their active workspace, and any other bench answers 404. Agents are named from that workspace, so
 * a person with no active workspace gets 409, except to mark a thread answered or cancel a task. The
 * task they cancel names no agent.
 */
export class TaskThreadRoutes {
  private readonly queue: TaskQueue;
  private readonly threads: OwnedTaskThreads;
  private readonly owner: TaskOwner;
  private readonly member: TaskMember;
  private readonly factsLookup: TaskViewFactsLookup;

  constructor(props: z.input<typeof taskThreadRoutesPropsSchema>) {
    const parsed = taskThreadRoutesPropsSchema.parse(props);
    this.queue = parsed.queue;
    this.threads = parsed.threads;
    this.owner = new TaskOwner({ identity: parsed.identity });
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
        const { ownerUserId, workspaceId } = await this.member.of(request);
        const listed = await this.threads.list({
          ownerUserId,
          status: request.query.status,
        });
        const facts = await this.factsLookup.of({
          workspaceId,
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
        const { ownerUserId, workspaceId } = await this.member.of(request);
        const { thread, tasks } = await this.threads.detail({
          ownerUserId,
          threadId: request.params.threadId,
        });
        const facts = await this.factsLookup.of({ workspaceId, tasks });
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
          task: await this.view(created.task, member),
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
        return reply.code(201).send(await this.view(task, member));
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
      async (request) => {
        const task = await this.queue.cancel({
          ownerUserId: await this.owner.of(request),
          taskId: request.params.taskId,
        });
        const workspaceId = await this.member.workspaceOf(request);
        return this.view(task, { workspaceId });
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
        return reply.code(201).send(await this.view(task, member));
      },
    );
  }

  private async view(
    task: Task,
    reader: { workspaceId: string | null },
  ): Promise<TaskView> {
    const facts = await this.factsLookup.of({
      workspaceId: reader.workspaceId,
      tasks: [task],
    });
    return TaskPresenter.task(task, facts);
  }
}
