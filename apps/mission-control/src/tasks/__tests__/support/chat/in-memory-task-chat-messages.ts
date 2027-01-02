import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  ChatMessage,
  ChatMessageTake,
  TranscriptEntry,
} from '#src/tasks/contracts/task-transcript.ts';
import type { TaskPlace } from '#src/tasks/contracts/task-operations.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { NamedChatSettings } from '#src/tasks/definitions/task-chat-settings/named-chat-settings.ts';
import type { ChatMessageSettings } from '#src/tasks/definitions/task-chat-settings/task-chat-settings.ts';
import { InMemoryTaskTranscript } from '#src/tasks/__tests__/support/chat/in-memory-task-transcript.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import type { TaskChatMessageRepository } from '#src/tasks/repositories/task-chat-messages/task-chat-message-repository.ts';

const inMemoryTaskChatMessagesPropsSchema = z.object({
  stored: z.custom<ChatMessage[]>((value) => Array.isArray(value)),
  transcript: z.instanceof(InMemoryTaskTranscript),
  tasks: z
    .custom<Map<string, Task>>((value) => value instanceof Map)
    .describe('The task rows a message with settings changes.'),
});

/** Chat messages held in memory, pending until acknowledged as the Postgres repository keeps them. */
export class InMemoryTaskChatMessages implements TaskChatMessageRepository {
  private readonly stored: ChatMessage[];
  private readonly transcript: InMemoryTaskTranscript;
  private readonly tasks: Map<string, Task>;

  constructor(props: z.input<typeof inMemoryTaskChatMessagesPropsSchema>) {
    const parsed = inMemoryTaskChatMessagesPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.transcript = parsed.transcript;
    this.tasks = parsed.tasks;
  }

  async recordMessage(props: {
    workspaceId: string;
    taskId: string;
    authorUserId: string;
    text: string;
    imageIds: string[];
    sendNow: boolean;
    settings?: ChatMessageSettings | undefined;
    now: Date;
  }): Promise<{
    entry: TranscriptEntry;
    message: ChatMessage;
    chatChanged: boolean;
  }> {
    const chatChanged = this.changeChat(props);
    const entry = this.transcript.appendOwner(props);
    const message: ChatMessage = {
      id: randomUUID(),
      taskId: props.taskId,
      seq: entry.seq,
      text: props.text,
      authorUserId: props.authorUserId,
      imageIds: [...props.imageIds],
      createdAt: props.now,
      sendNow: props.sendNow,
      settings: structuredClone(props.settings ?? null),
      servedAt: null,
      ackedAt: null,
    };
    this.stored.push(message);
    return {
      entry: {
        ...entry,
        author: this.transcript.authorOf(message.authorUserId),
        sendNow: message.sendNow,
      },
      message: structuredClone(message),
      chatChanged,
    };
  }

  async pending(task: TaskPlace): Promise<ChatMessage[]> {
    return this.unacknowledged(task.taskId).map((message) =>
      structuredClone(message),
    );
  }

  async serve(props: {
    workspaceId: string;
    taskId: string;
    take: ChatMessageTake;
    now: Date;
  }): Promise<ChatMessage[]> {
    const wanted = this.unacknowledged(props.taskId).filter(
      (message) => props.take === 'all' || message.sendNow,
    );
    const firstServed = wanted.filter((message) => message.servedAt === null);
    for (const message of firstServed) {
      message.servedAt = props.now;
    }
    if (props.take === 'urgent') {
      this.overtake(firstServed);
    }

    return wanted.map((message) => structuredClone(message));
  }

  async acknowledge(props: {
    workspaceId: string;
    taskId: string;
    ids: readonly string[];
    now: Date;
  }): Promise<ChatMessage[]> {
    const acknowledged: ChatMessage[] = [];
    for (const message of this.stored) {
      if (
        message.taskId === props.taskId &&
        message.ackedAt === null &&
        props.ids.includes(message.id)
      ) {
        message.ackedAt = props.now;
        acknowledged.push(structuredClone(message));
      }
    }
    return acknowledged;
  }

  async editWaiting(props: {
    workspaceId: string;
    taskId: string;
    authorUserId: string;
    seq: number;
    text: string;
    sendNow: boolean;
  }): Promise<TranscriptEntry | null> {
    const message = this.stored.find(
      (held) =>
        held.taskId === props.taskId &&
        held.seq === props.seq &&
        held.authorUserId === props.authorUserId &&
        held.servedAt === null &&
        held.ackedAt === null,
    );
    if (message === undefined) {
      return null;
    }
    const entry = this.transcript.rewriteOwner(props);
    if (entry === null) {
      throw new TaskStoreWriteError({ record: 'transcript entry' });
    }
    message.text = props.text;
    message.sendNow ||= props.sendNow;
    return { ...entry, sendNow: message.sendNow };
  }

  private changeChat(props: {
    taskId: string;
    settings?: ChatMessageSettings | undefined;
  }): boolean {
    const task = this.tasks.get(props.taskId);
    const { model, effort } = props.settings ?? {};
    const changed =
      task !== undefined &&
      ((model !== undefined && model !== task.model) ||
        (effort !== undefined && effort !== task.effort));
    if (changed) {
      task.model = model === undefined ? task.model : model;
      task.effort = effort === undefined ? task.effort : effort;
    }
    return changed;
  }

  private overtake(served: readonly ChatMessage[]): void {
    for (const later of served) {
      const named = new Set(NamedChatSettings.fields(later.settings));
      const earlier = this.unacknowledged(later.taskId).filter(
        (message) => message.seq < later.seq,
      );
      for (const message of earlier) {
        if (message.settings !== null && named.size > 0) {
          const left = Object.entries(message.settings).filter(
            ([field]) => !named.has(field),
          );
          message.settings =
            left.length === 0 ? null : Object.fromEntries(left);
        }
      }
    }
  }

  private unacknowledged(taskId: string): ChatMessage[] {
    return this.stored
      .filter(
        (message) => message.taskId === taskId && message.ackedAt === null,
      )
      .toSorted((left, right) => left.seq - right.seq);
  }
}
