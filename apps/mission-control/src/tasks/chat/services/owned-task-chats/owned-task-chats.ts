import { z } from 'zod';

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
import type { TaskTranscriptRepository } from '#src/tasks/repositories/task-transcript/task-transcript-repository.ts';
import type { ChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import { StartedWork } from '#src/tasks/services/started-work/started-work.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import type { OwnedTaskImages } from '#src/tasks/images/services/owned-task-images/owned-task-images.ts';
import type { TaskChatEvents } from '#src/tasks/services/task-live-updates/task-live-updates.ts';
import type {
  TaskOpenQuestion,
  TaskQuestions,
} from '#src/tasks/chat/services/task-questions/task-questions.ts';

const storedOwnedTaskChatsPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'find' | 'findStartedBy'>>(),
  chatTasks:
    z.custom<Pick<ChatTaskRepository, 'resume' | 'requestInterrupt'>>(),
  transcript: z.custom<Pick<TaskTranscriptRepository, 'page'>>(),
  messages:
    z.custom<
      Pick<TaskChatMessageRepository, 'recordOwnerMessage' | 'editWaiting'>
    >(),
  announcements: z.custom<TaskAnnouncements>(),
  events: z.custom<TaskChatEvents>(),
  questions: z.custom<TaskQuestions>(),
  images: z.custom<Pick<OwnedTaskImages, 'check'>>(),
});

export interface OwnedTaskChats {
  /** Says something in the owner's chat: the line joins the transcript, and the message waits for the bench until it acknowledges it. A `resumable` chat is queued again. Rejects with `TaskNotFoundError` for a task that is not the person's in the workspace, with `TaskNotChatError` for one that is not a chat, with `TaskAlreadyEndedError` for a chat that ended, and with `TaskImageRefusedError` for more than 4 images or one the person did not upload for this chat. */
  send(
    props: TaskRequester & {
      taskId: string;
      text: string;
      imageIds: string[];
      sendNow: boolean;
    },
  ): Promise<TranscriptEntry>;
  /**
   * Changes a message of the owner's chat that its bench has not fetched, and with `sendNow` has it
   * served at once. Rejects with `TaskMessageNotFoundError` for a `seq` that is not an owner line,
   * with `TaskMessageAlreadyTakenError` once a bench has fetched the message, and otherwise as
   * `send` does.
   */
  edit(
    props: TaskRequester & {
      taskId: string;
      seq: number;
      text: string;
      sendNow: boolean;
    },
  ): Promise<TranscriptEntry>;
  /** Asks the chat to stop what it is doing, once its bench next reads its messages. A chat no bench holds has nothing to stop, so the task comes back as it was. It needs no workspace, so a person can always stop their own work. Rejects as `send` does for a task that is not theirs, not a chat or ended. */
  interrupt(props: { ownerUserId: string; taskId: string }): Promise<Task>;
  /** The chat's lines after `afterSeq`, in order, at most `limit`. Rejects with `TaskNotFoundError` for a task that is not the person's in the workspace. */
  transcript(
    props: TaskRequester & {
      taskId: string;
      afterSeq: number;
      limit: number;
    },
  ): Promise<TranscriptEntry[]>;
  /** The person's task with the open questions its agent asked. Rejects with `TaskNotFoundError` for a task that is not the person's in the workspace. */
  view(
    props: TaskRequester & { taskId: string },
  ): Promise<{ task: Task; openQuestions: TaskOpenQuestion[] }>;
}

/** The person's side of a chat. Every call but `interrupt` is scoped to the person and their workspace: another one's task is "not found", never "forbidden". */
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
    'recordOwnerMessage' | 'editWaiting'
  >;
  private readonly announcements: TaskAnnouncements;
  private readonly events: TaskChatEvents;
  private readonly questions: TaskQuestions;
  private readonly images: Pick<OwnedTaskImages, 'check'>;

  constructor(props: z.input<typeof storedOwnedTaskChatsPropsSchema>) {
    const parsed = storedOwnedTaskChatsPropsSchema.parse(props);
    this.tasks = parsed.tasks;
    this.openChats = new RepositoryOpenTaskChatLookup({ tasks: parsed.tasks });
    this.chatTasks = parsed.chatTasks;
    this.lines = parsed.transcript;
    this.messages = parsed.messages;
    this.announcements = parsed.announcements;
    this.events = parsed.events;
    this.questions = parsed.questions;
    this.images = parsed.images;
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
    await this.images.check({
      ownerUserId: task.ownerUserId,
      taskId: task.id,
      imageIds: props.imageIds,
    });
    const now = new Date();

    const { entry } = await this.messages.recordOwnerMessage({
      taskId: task.id,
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
    const message = { taskId: task.id, seq: props.seq };

    const entry = await this.messages.editWaiting({
      ...message,
      text: props.text,
      sendNow: props.sendNow,
    });
    if (entry === null) {
      if (!(await this.isOwnerLine(message))) {
        throw new TaskMessageNotFoundError(message);
      }
      throw new TaskMessageAlreadyTakenError(message);
    }

    this.events.messageEdited({ task, seq: entry.seq });
    return entry;
  }

  async interrupt(props: {
    ownerUserId: string;
    taskId: string;
  }): Promise<Task> {
    const task = await this.openChats.findStartedBy(props);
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
    const task = await this.owned(props);
    return this.lines.page({
      taskId: task.id,
      afterSeq: props.afterSeq,
      limit: props.limit,
    });
  }

  async view(
    props: TaskRequester & { taskId: string },
  ): Promise<{ task: Task; openQuestions: TaskOpenQuestion[] }> {
    const task = await this.owned(props);
    return { task, openQuestions: await this.questions.openFor(task) };
  }

  private async isOwnerLine(props: {
    taskId: string;
    seq: number;
  }): Promise<boolean> {
    const [line] = await this.lines.page({
      taskId: props.taskId,
      afterSeq: props.seq - 1,
      limit: 1,
    });
    return line?.seq === props.seq && line.role === 'owner';
  }

  private async owned(
    props: TaskRequester & { taskId: string },
  ): Promise<Task> {
    const task = StartedWork.by(
      props.ownerUserId,
      await this.tasks.find(props),
    );
    if (task === null) {
      throw new TaskNotFoundError({ taskId: props.taskId });
    }
    return task;
  }
}
