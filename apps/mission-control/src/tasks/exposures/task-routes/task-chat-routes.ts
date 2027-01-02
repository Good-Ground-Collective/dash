import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { RouteWrites } from '#src/platform/contracts/route-writes.ts';
import { chatCommandsSchema } from '#src/tasks/contracts/session-options/session-options.ts';
import {
  chatMessageBodySchema,
  chatMessageEditBodySchema,
  chatMessageParamsSchema,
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
import { TaskPresenter } from '#src/tasks/exposures/task-routes/task-presenter.ts';
import { TaskViewer } from '#src/tasks/exposures/task-routes/task-viewer.ts';
import type { OwnedTaskImages } from '#src/tasks/images/services/owned-task-images/owned-task-images.ts';
import type { TaskViewFactsLookup } from '#src/tasks/services/task-view-facts-lookup/task-view-facts-lookup.ts';
import type { ChatSessionOptions } from '#src/tasks/chat/services/chat-session-options/chat-session-options.ts';
import type { OwnedTaskChats } from '#src/tasks/chat/services/owned-task-chats/owned-task-chats.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const taskChatRoutesPropsSchema = z.object({
  chats: z.custom<OwnedTaskChats>(),
  chatOptions: z.custom<ChatSessionOptions>(),
  images: z.custom<Pick<OwnedTaskImages, 'available'>>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  factsLookup: z.custom<TaskViewFactsLookup>(),
});

/**
 * For the chats of the signed-in person's active workspace, whoever started them: read a chat with
 * the questions its agent asked and the models it offers, read the commands it offers and its
 * transcript a page at a time, say something in it, edit a message of one's own that its bench has
 * not fetched, and interrupt it. A task of another
 * workspace answers 404, a person with no active workspace gets 409, and a message, edit or
 * interrupt for a chat that ended answers 409, as does a message or edit from someone else after
 * the starter left the workspace, and an edit of a message the bench has fetched. An edit of a line
 * that is not the person's own message answers 404. Interrupting a chat one started works from any
 * workspace and with none, so a person can always stop their own work. A message naming more than
 * 4 images, or one not uploaded for the chat, answers 422. A message whose settings name a model or
 * an effort, for a chat whose bench does not take settings, answers 422
 * `TASK_BENCH_NO_CHAT_SETTINGS`, and nothing is stored.
 */
export class TaskChatRoutes {
  private readonly chats: OwnedTaskChats;
  private readonly chatOptions: ChatSessionOptions;
  private readonly images: Pick<OwnedTaskImages, 'available'>;
  private readonly viewer: TaskViewer;
  private readonly member: TaskMember;
  private readonly factsLookup: TaskViewFactsLookup;

  constructor(props: z.input<typeof taskChatRoutesPropsSchema>) {
    const parsed = taskChatRoutesPropsSchema.parse(props);
    this.chats = parsed.chats;
    this.chatOptions = parsed.chatOptions;
    this.images = parsed.images;
    this.viewer = new TaskViewer(parsed);
    this.member = new TaskMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
    this.factsLookup = parsed.factsLookup;
  }

  register(app: ZodFastifyInstance): void {
    this.registerReads(app);
    this.registerCommands(app);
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
        const chat = await this.chats.view({
          ...(await this.member.of(request)),
          taskId: request.params.taskId,
        });
        const [facts, chatSettingsSupported, models] = await Promise.all([
          this.factsLookup.of({ tasks: [chat.task] }),
          this.factsLookup.takesChatSettings({ task: chat.task }),
          this.chatOptions.models({ task: chat.task }),
        ]);
        return TaskPresenter.chatTask({
          ...chat,
          ...models,
          imagesAvailable: this.images.available,
          chatSettingsSupported,
          facts,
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
          ...(await this.member.of(request)),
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

  private registerCommands(app: ZodFastifyInstance): void {
    app.get(
      '/api/tasks/:taskId/commands',
      {
        schema: {
          params: taskParamsSchema,
          response: { 200: chatCommandsSchema },
        },
      },
      async (request) => ({
        commands: await this.chatOptions.commands({
          ...(await this.member.of(request)),
          taskId: request.params.taskId,
        }),
      }),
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
          ...(await this.member.of(request)),
          taskId: request.params.taskId,
          ...request.body,
        });
        return reply.code(201).send(TaskPresenter.transcriptEntry(entry));
      },
    );

    app.patch(
      '/api/tasks/:taskId/messages/:seq',
      {
        config: RouteWrites.browser(),
        schema: {
          params: chatMessageParamsSchema,
          body: chatMessageEditBodySchema,
          response: { 200: transcriptEntryViewSchema },
        },
      },
      async (request) => {
        const entry = await this.chats.edit({
          ...(await this.member.of(request)),
          ...request.params,
          ...request.body,
        });
        return TaskPresenter.transcriptEntry(entry);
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
          ...(await this.viewer.of(request)),
          taskId: request.params.taskId,
        });
        return TaskPresenter.task(
          task,
          await this.factsLookup.of({ tasks: [task] }),
        );
      },
    );
  }
}
