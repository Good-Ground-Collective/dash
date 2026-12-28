import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  ChatMessage,
  ChatMessageTake,
  TranscriptEntry,
} from '#src/tasks/contracts/task-transcript.ts';
import type { TaskPlace } from '#src/tasks/contracts/task-operations.ts';
import { InMemoryTaskTranscript } from '#src/tasks/__tests__/support/chat/in-memory-task-transcript.ts';
import { TaskStoreWriteError } from '#src/tasks/errors.ts';
import type { TaskChatMessageRepository } from '#src/tasks/repositories/task-chat-messages/task-chat-message-repository.ts';

const inMemoryTaskChatMessagesPropsSchema = z.object({
  stored: z.custom<ChatMessage[]>((value) => Array.isArray(value)),
  transcript: z.instanceof(InMemoryTaskTranscript),
});

/** Chat messages held in memory, pending until acknowledged as the Postgres repository keeps them. */
export class InMemoryTaskChatMessages implements TaskChatMessageRepository {
  private readonly stored: ChatMessage[];
  private readonly transcript: InMemoryTaskTranscript;

  constructor(props: z.input<typeof inMemoryTaskChatMessagesPropsSchema>) {
    const parsed = inMemoryTaskChatMessagesPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.transcript = parsed.transcript;
  }

  async recordMessage(props: {
    workspaceId: string;
    taskId: string;
    authorUserId: string;
    text: string;
    imageIds: string[];
    sendNow: boolean;
    now: Date;
  }): Promise<{ entry: TranscriptEntry; message: ChatMessage }> {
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
    return this.unacknowledged(props.taskId)
      .filter((message) => props.take === 'all' || message.sendNow)
      .map((message) => {
        message.servedAt ??= props.now;
        return structuredClone(message);
      });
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

  private unacknowledged(taskId: string): ChatMessage[] {
    return this.stored
      .filter(
        (message) => message.taskId === taskId && message.ackedAt === null,
      )
      .toSorted((left, right) => left.seq - right.seq);
  }
}
