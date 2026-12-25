import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import {
  chatMessageBodySchema,
  chatTaskViewSchema,
  transcriptEntryViewSchema,
  transcriptPageSchema,
  transcriptQuerySchema,
} from '#src/tasks/contracts/task-chat-routes.ts';
import {
  taskParamsSchema,
  taskViewSchema,
} from '#src/tasks/contracts/task-routes.ts';
import { TaskMember } from '#src/tasks/exposures/task-routes/task-member.ts';
import { TaskOwner } from '#src/tasks/exposures/task-routes/task-owner.ts';
import { TaskPresenter } from '#src/tasks/exposures/task-routes/task-presenter.ts';
import type { OwnedTaskImages } from '#src/tasks/images/services/owned-task-images/owned-task-images.ts';
import type { TaskViewFactsLookup } from '#src/tasks/services/task-view-facts-lookup/task-view-facts-lookup.ts';
import type { OwnedTaskChats } from '#src/tasks/chat/services/owned-task-chats/owned-task-chats.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const taskChatRoutesPropsSchema = z.object({
  chats: z.custom<OwnedTaskChats>(),
  images: z.custom<Pick<OwnedTaskImages, 'available'>>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  factsLookup: z.custom<TaskViewFactsLookup>(),
});

/**
 * For the signed-in person's chats: read a chat with the questions its agent is waiting on, read its transcript a page at a time, say something in it, and interrupt it. Every route is scoped to the person, so a task that is not theirs answers 404, and a message or interrupt for a chat that ended answers 409. A message naming more than 4 images, or one the person did not upload for the chat, answers 422. Reading a chat answers 409 for a person with no active workspace; interrupting one still works, and names no agent.
 */
export class TaskChatRoutes {
  private readonly chats: OwnedTaskChats;
  private readonly images: Pick<OwnedTaskImages, 'available'>;
  private readonly owner: TaskOwner;
  private readonly member: TaskMember;
  private readonly factsLookup: TaskViewFactsLookup;

  constructor(props: z.input<typeof taskChatRoutesPropsSchema>) {
    const parsed = taskChatRoutesPropsSchema.parse(props);
    this.chats = parsed.chats;
    this.images = parsed.images;
    this.owner = new TaskOwner({ identity: parsed.identity });
    this.member = new TaskMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
    this.factsLookup = parsed.factsLookup;
  }

  register(app: ZodFastifyInstance): void {
    this.registerReads(app);
    this.registerWrites(app);
  }

  private registerReads(app: ZodFastifyInstance): void {
    app.get(
      '/api/tasks/:taskId',
      {
        schema: {
          params: taskParamsSchema,
          response: { 200: chatTaskViewSchema },
        },
      },
      async (request) => {
        const { ownerUserId, workspaceId } = await this.member.of(request);
        const chat = await this.chats.view({
          ownerUserId,
          taskId: request.params.taskId,
        });
        return TaskPresenter.chatTask({
          ...chat,
          imagesAvailable: this.images.available,
          facts: await this.factsLookup.of({
            workspaceId,
            tasks: [chat.task],
          }),
        });
      },
    );

    app.get(
      '/api/tasks/:taskId/transcript',
      {
        schema: {
          params: taskParamsSchema,
          querystring: transcriptQuerySchema,
          response: { 200: transcriptPageSchema },
        },
      },
      async (request) => {
        const { afterSeq, limit } = request.query;
        const entries = await this.chats.transcript({
          ownerUserId: await this.owner.of(request),
          taskId: request.params.taskId,
          afterSeq,
          limit,
        });
        return {
          entries: entries.map((entry) => TaskPresenter.transcriptEntry(entry)),
          nextAfterSeq:
            entries.length === limit ? (entries.at(-1)?.seq ?? null) : null,
        };
      },
    );
  }

  private registerWrites(app: ZodFastifyInstance): void {
    app.post(
      '/api/tasks/:taskId/messages',
      {
        config: RouteWrites.browser(),
        schema: {
          params: taskParamsSchema,
          body: chatMessageBodySchema,
          response: { 201: transcriptEntryViewSchema },
        },
      },
      async (request, reply) => {
        const entry = await this.chats.send({
          ownerUserId: await this.owner.of(request),
          taskId: request.params.taskId,
          ...request.body,
        });
        return reply.code(201).send(TaskPresenter.transcriptEntry(entry));
      },
    );

    app.post(
      '/api/tasks/:taskId/interrupt',
      {
        config: RouteWrites.browser(),
        schema: {
          params: taskParamsSchema,
          response: { 200: taskViewSchema },
        },
      },
      async (request) => {
        const task = await this.chats.interrupt({
          ownerUserId: await this.owner.of(request),
          taskId: request.params.taskId,
        });
        const workspaceId = await this.member.workspaceOf(request);
        return TaskPresenter.task(
          task,
          await this.factsLookup.of({ workspaceId, tasks: [task] }),
        );
      },
    );
  }
}
