import { z } from 'zod';

import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';
import {
  type TaskMessageDeliveredEvent,
  taskMessageDeliveredEventType,
  type TaskMessageEditedEvent,
  taskMessageEditedEventType,
  type TaskSessionOptionsUpdatedEvent,
  taskSessionOptionsUpdatedEventType,
  type TaskTextDeltaEvent,
  taskTextDeltaEventType,
  type TaskThreadUpdatedEvent,
  taskThreadUpdatedEventType,
  type TaskTranscriptUpdatedEvent,
  taskTranscriptUpdatedEventType,
  type TaskUpdatedEvent,
  taskUpdatedEventType,
} from '#src/tasks/contracts/task-live-events.ts';
import type { TaskChangeListener } from '#src/tasks/services/task-changes/task-changes.ts';

const publishedTaskLiveUpdatesPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
});

/** What a chat tells the open pages of its workspace's members. */
export interface TaskChatEvents {
  /** Tells the task's workspace that lines up to `seq` are in the transcript. Ids and the number only. */
  transcriptUpdated(props: { task: Task; seq: number }): void;
  /** Tells the task's workspace that the owner lines numbered `seqs` reached the agent. */
  messagesDelivered(props: { task: Task; seqs: number[] }): void;
  /** Tells the task's workspace that the owner line numbered `seq` has new text. */
  messageEdited(props: { task: Task; seq: number }): void;
  /** Tells the task's workspace that the models and commands of the chat were reported. Ids only. */
  sessionOptionsUpdated(props: { task: Task }): void;
  /** Tells the task's workspace the text the agent just wrote. Nothing is stored. */
  textDelta(props: { task: Task; text: string }): void;
}

/** Tells the members of the task's workspace that a task and its thread changed. Task and thread events carry ids and states only, so a question or an answer never travels on the stream. A chat's text delta is the one exception: it carries the text the agent is writing. */
export class PublishedTaskLiveUpdates
  implements TaskChangeListener, TaskChatEvents
{
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof publishedTaskLiveUpdatesPropsSchema>) {
    this.liveEvents =
      publishedTaskLiveUpdatesPropsSchema.parse(props).liveEvents;
  }

  async changed(task: Task, thread: ResearchThread): Promise<void> {
    const audience = {
      kind: 'workspace',
      workspaceId: task.workspaceId,
    } as const;

    const updated: TaskUpdatedEvent = {
      taskId: task.id,
      threadId: task.threadId,
      state: task.state,
    };
    const threadUpdated: TaskThreadUpdatedEvent = {
      threadId: thread.id,
      status: thread.status,
      objectiveId: thread.scopeId,
    };

    this.liveEvents.publish({
      type: taskUpdatedEventType,
      audience,
      data: updated,
    });
    this.liveEvents.publish({
      type: taskThreadUpdatedEventType,
      audience,
      data: threadUpdated,
    });
  }

  async ended(): Promise<void> {}

  transcriptUpdated(props: { task: Task; seq: number }): void {
    const event: TaskTranscriptUpdatedEvent = {
      taskId: props.task.id,
      threadId: props.task.threadId,
      seq: props.seq,
    };
    this.liveEvents.publish({
      type: taskTranscriptUpdatedEventType,
      audience: { kind: 'workspace', workspaceId: props.task.workspaceId },
      data: event,
    });
  }

  messagesDelivered(props: { task: Task; seqs: number[] }): void {
    const event: TaskMessageDeliveredEvent = {
      taskId: props.task.id,
      threadId: props.task.threadId,
      seqs: props.seqs,
    };
    this.liveEvents.publish({
      type: taskMessageDeliveredEventType,
      audience: { kind: 'workspace', workspaceId: props.task.workspaceId },
      data: event,
    });
  }

  messageEdited(props: { task: Task; seq: number }): void {
    const event: TaskMessageEditedEvent = {
      taskId: props.task.id,
      threadId: props.task.threadId,
      seq: props.seq,
    };
    this.liveEvents.publish({
      type: taskMessageEditedEventType,
      audience: { kind: 'workspace', workspaceId: props.task.workspaceId },
      data: event,
    });
  }

  sessionOptionsUpdated(props: { task: Task }): void {
    const event: TaskSessionOptionsUpdatedEvent = {
      taskId: props.task.id,
      threadId: props.task.threadId,
    };
    this.liveEvents.publish({
      type: taskSessionOptionsUpdatedEventType,
      audience: { kind: 'workspace', workspaceId: props.task.workspaceId },
      data: event,
    });
  }

  textDelta(props: { task: Task; text: string }): void {
    const event: TaskTextDeltaEvent = {
      taskId: props.task.id,
      threadId: props.task.threadId,
      text: props.text,
    };
    this.liveEvents.publish({
      type: taskTextDeltaEventType,
      audience: { kind: 'workspace', workspaceId: props.task.workspaceId },
      data: event,
    });
  }
}
