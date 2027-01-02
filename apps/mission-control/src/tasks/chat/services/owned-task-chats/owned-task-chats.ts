import { z } from 'zod';

import type {
  ChatModels,
  SessionOptions,
} from '#src/tasks/contracts/session-options/session-options.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { TranscriptEntry } from '#src/tasks/contracts/task-transcript.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import {
  TaskMessageAlreadyTakenError,
  TaskMessageNotFoundError,
  TaskNotFoundError,
} from '#src/tasks/errors.ts';
import {
  type OpenTaskChatLookup,
  RepositoryOpenTaskChatLookup,
} from '#src/tasks/chat/services/open-task-chat-lookup/open-task-chat-lookup.ts';
import type { TaskChatMessageRepository } from '#src/tasks/repositories/task-chat-messages/task-chat-message-repository.ts';
import type { TaskSessionOptionsRepository } from '#src/tasks/repositories/task-session-options/task-session-options-repository.ts';
import type { TaskTranscriptRepository } from '#src/tasks/repositories/task-transcript/task-transcript-repository.ts';
import type { ChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import type { OwnedTaskImages } from '#src/tasks/images/services/owned-task-images/owned-task-images.ts';
import type { TaskChatEvents } from '#src/tasks/services/task-live-updates/task-live-updates.ts';
import type {
  TaskOpenQuestion,
  TaskQuestion,
  TaskQuestions,
} from '#src/tasks/chat/services/task-questions/task-questions.ts';
import {
  type TaskStarterPresence,
  WorkspaceTaskStarterPresence,
} from '#src/tasks/services/task-starter-presence/task-starter-presence.ts';
import type { SignedInViewer } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const storedOwnedTaskChatsPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'find' | 'findStartedBy'>>(),
  chatTasks:
    z.custom<Pick<ChatTaskRepository, 'resume' | 'requestInterrupt'>>(),
  transcript: z.custom<Pick<TaskTranscriptRepository, 'page'>>(),
  messages:
    z.custom<
      Pick<TaskChatMessageRepository, 'recordMessage' | 'editWaiting'>
    >(),
  announcements: z.custom<TaskAnnouncements>(),
  events: z.custom<TaskChatEvents>(),
  sessionOptions:
    z.custom<Pick<TaskSessionOptionsRepository, 'models' | 'commands'>>(),
  questions: z.custom<TaskQuestions>(),
  images: z.custom<Pick<OwnedTaskImages, 'check'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

export interface OwnedTaskChats {
  /** Says something in a chat of the workspace: the line joins the transcript with its author, and the message waits for the bench until it acknowledges it. A `resumable` chat is queued again, to run on its starter's Claude token. Rejects with `TaskNotFoundError` for a task that is not of the workspace, with `TaskNotChatError` for one that is not a chat, with `TaskAlreadyEndedError` for a chat that ended, with `TaskStarterLeftError` when someone else writes after the starter left, and with `TaskImageRefusedError` for more than 4 images or one not uploaded for this chat. */
  send(
    props: TaskRequester & {
      taskId: string;
      text: string;
      imageIds: string[];
      sendNow: boolean;
    },
  ): Promise<TranscriptEntry>;
  /**
   * Changes a message the person sent that its bench has not fetched, and with `sendNow` has it
   * served at once. Rejects with `TaskMessageNotFoundError` for a `seq` that is not a message of
   * theirs, with `TaskMessageAlreadyTakenError` once a bench has fetched the message, and otherwise
   * as `send` does.
   */
  edit(
    props: TaskRequester & {
      taskId: string;
      seq: number;
      text: string;
      sendNow: boolean;
    },
  ): Promise<TranscriptEntry>;
  /** Asks the chat to stop what it is doing, once its bench next reads its messages. A chat no bench holds has nothing to stop, so the task comes back as it was. It takes the tasks `StoppableTaskLookup` gives the person, and rejects with `TaskNotFoundError` for any other, and as `send` does for one that is not a chat or ended. */
  interrupt(props: SignedInViewer & { taskId: string }): Promise<Task>;
  /** The chat's lines after `afterSeq`, in order, at most `limit`. Rejects with `TaskNotFoundError` for a task that is not of the workspace. */
  transcript(
    props: TaskRequester & {
      taskId: string;
      afterSeq: number;
      limit: number;
    },
  ): Promise<TranscriptEntry[]>;
  /**
   * The workspace's task with the questions its agent asked: the open ones, and all of them with
   * their answers, and the models it offers as `TaskSessionOptionsRepository.models` answers them,
   * none for a task that is not a chat. Rejects with `TaskNotFoundError` for a task that is not of
   * the workspace.
   */
  view(props: TaskRequester & { taskId: string }): Promise<
    ChatModels & {
      task: Task;
      openQuestions: TaskOpenQuestion[];
      questions: TaskQuestion[];
    }
  >;
  /**
   * The commands the chat offers, as `TaskSessionOptionsRepository.commands` answers them, none for
   * a task that is not a chat. Rejects with `TaskNotFoundError` for a task that is not of the
   * workspace.
   */
  commands(
    props: TaskRequester & { taskId: string },
  ): Promise<SessionOptions['commands']>;
}

/** A member's side of a chat. Every call but `interrupt` is scoped to their active workspace: another one's task is "not found", never "forbidden". */
export class StoredOwnedTaskChats implements OwnedTaskChats {
  private readonly tasks: Pick<TaskRepository, 'find'>;
  private readonly openChats: OpenTaskChatLookup;
  private readonly chatTasks: Pick<
    ChatTaskRepository,
    'resume' | 'requestInterrupt'
  >;
  private readonly lines: Pick<TaskTranscriptRepository, 'page'>;
  private readonly messages: Pick<
    TaskChatMessageRepository,
    'recordMessage' | 'editWaiting'
  >;
  private readonly announcements: TaskAnnouncements;
  private readonly events: TaskChatEvents;
  private readonly sessionOptions: Pick<
    TaskSessionOptionsRepository,
    'models' | 'commands'
  >;
  private readonly questions: TaskQuestions;
  private readonly images: Pick<OwnedTaskImages, 'check'>;
  private readonly starter: TaskStarterPresence;

  constructor(props: z.input<typeof storedOwnedTaskChatsPropsSchema>) {
    const parsed = storedOwnedTaskChatsPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.openChats = new RepositoryOpenTaskChatLookup({ tasks: parsed.tasks });
    this.chatTasks = parsed.chatTasks;
    this.lines = parsed.transcript;
    this.messages = parsed.messages;
    this.announcements = parsed.announcements;
    this.events = parsed.events;
    this.sessionOptions = parsed.sessionOptions;
    this.questions = parsed.questions;
    this.images = parsed.images;
    this.starter = new WorkspaceTaskStarterPresence(parsed);
  }

  async send(
    props: TaskRequester & {
      taskId: string;
      text: string;
      imageIds: string[];
      sendNow: boolean;
    },
  ): Promise<TranscriptEntry> {
    const task = await this.openChats.find(props);
    await this.starter.require({
      starterUserId: task.ownerUserId,
      askingUserId: props.userId,
      workspaceId: task.workspaceId,
    });
    await this.images.check({
      workspaceId: task.workspaceId,
      taskId: task.id,
      imageIds: props.imageIds,
    });
    const now = new Date();

    const { entry } = await this.messages.recordMessage({
      workspaceId: task.workspaceId,
      taskId: task.id,
      authorUserId: props.userId,
      text: props.text,
      imageIds: props.imageIds,
      sendNow: props.sendNow,
      now,
    });

    const queued = await this.chatTasks.resume({
      workspaceId: task.workspaceId,
      taskId: task.id,
    });
    if (queued !== null) {
      await this.announcements.announce({ task: queued, now });
    }
    this.events.transcriptUpdated({ task, seq: entry.seq });
    return entry;
  }

  async edit(
    props: TaskRequester & {
      taskId: string;
      seq: number;
      text: string;
      sendNow: boolean;
    },
  ): Promise<TranscriptEntry> {
    const task = await this.openChats.find(props);
    await this.starter.require({
      starterUserId: task.ownerUserId,
      askingUserId: props.userId,
      workspaceId: task.workspaceId,
    });
    const message = { taskId: task.id, seq: props.seq };
    const { workspaceId } = task;

    const entry = await this.messages.editWaiting({
      ...message,
      workspaceId,
      authorUserId: props.userId,
      text: props.text,
      sendNow: props.sendNow,
    });
    if (entry === null) {
      if (
        !(await this.isOwnLine({
          ...message,
          workspaceId,
          userId: props.userId,
        }))
      ) {
        throw new TaskMessageNotFoundError(message);
      }
      throw new TaskMessageAlreadyTakenError(message);
    }

    this.events.messageEdited({ task, seq: entry.seq });
    return entry;
  }

  async interrupt(props: SignedInViewer & { taskId: string }): Promise<Task> {
    const task = await this.openChats.findStoppable(props);
    const interrupted = await this.chatTasks.requestInterrupt({
      workspaceId: task.workspaceId,
      taskId: task.id,
      now: new Date(),
    });
    return interrupted ?? task;
  }

  async transcript(
    props: TaskRequester & {
      taskId: string;
      afterSeq: number;
      limit: number;
    },
  ): Promise<TranscriptEntry[]> {
    const task = await this.required(props);
    return this.lines.page({
      workspaceId: task.workspaceId,
      taskId: task.id,
      afterSeq: props.afterSeq,
      limit: props.limit,
    });
  }

  async view(props: TaskRequester & { taskId: string }): Promise<
    ChatModels & {
      task: Task;
      openQuestions: TaskOpenQuestion[];
      questions: TaskQuestion[];
    }
  > {
    const task = await this.required(props);
    const [openQuestions, questions, models] = await Promise.all([
      this.questions.openFor(task),
      this.questions.allFor(task),
      this.modelsOf(task),
    ]);
    return { task, openQuestions, questions, ...models };
  }

  async commands(
    props: TaskRequester & { taskId: string },
  ): Promise<SessionOptions['commands']> {
    const task = await this.required(props);
    if (task.kind !== 'chat') {
      return [];
    }
    return this.sessionOptions.commands({
      workspaceId: task.workspaceId,
      taskId: task.id,
    });
  }

  private async modelsOf(task: Task): Promise<ChatModels> {
    if (task.kind !== 'chat') {
      return { models: [], currentModel: null };
    }
    return this.sessionOptions.models({
      workspaceId: task.workspaceId,
      taskId: task.id,
    });
  }

  private async isOwnLine(props: {
    workspaceId: string;
    taskId: string;
    seq: number;
    userId: string;
  }): Promise<boolean> {
    const [line] = await this.lines.page({
      workspaceId: props.workspaceId,
      taskId: props.taskId,
      afterSeq: props.seq - 1,
      limit: 1,
    });
    return (
      line?.seq === props.seq &&
      line.role === 'owner' &&
      line.author?.userId === props.userId
    );
  }

  private async required(
    props: TaskRequester & { taskId: string },
  ): Promise<Task> {
    const task = await this.tasks.find(props);
    if (task === null) {
      throw new TaskNotFoundError({ taskId: props.taskId });
    }
    return task;
  }
}
