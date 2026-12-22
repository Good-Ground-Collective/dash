import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { ChatMessage } from '#src/tasks/contracts/task-transcript.ts';
import type { TaskChatMessageRepository } from '#src/tasks/repositories/task-chat-messages/task-chat-message-repository.ts';

const inMemoryTaskChatMessagesPropsSchema = z.object({
  stored: z.custom<ChatMessage[]>((value) => Array.isArray(value)),
});

/** Chat messages held in memory, pending until acknowledged as the Postgres repository keeps them. */
export class InMemoryTaskChatMessages implements TaskChatMessageRepository {
  private readonly stored: ChatMessage[];

  constructor(props: z.input<typeof inMemoryTaskChatMessagesPropsSchema>) {
    this.stored = inMemoryTaskChatMessagesPropsSchema.parse(props).stored;
  }

  async insert(props: {
    taskId: string;
    seq: number;
    text: string;
    imageIds: string[];
    now: Date;
  }): Promise<ChatMessage> {
    const message: ChatMessage = {
      id: randomUUID(),
      taskId: props.taskId,
      seq: props.seq,
      text: props.text,
      imageIds: [...props.imageIds],
      createdAt: props.now,
      ackedAt: null,
    };
    this.stored.push(message);
    return structuredClone(message);
  }

  async pending(taskId: string): Promise<ChatMessage[]> {
    return this.stored
      .filter(
        (message) => message.taskId === taskId && message.ackedAt === null,
      )
      .toSorted((left, right) => left.seq - right.seq)
      .map((message) => structuredClone(message));
  }

  async acknowledge(props: {
    taskId: string;
    ids: readonly string[];
    now: Date;
  }): Promise<number> {
    let acknowledged = 0;
    for (const message of this.stored) {
      if (
        message.taskId === props.taskId &&
        message.ackedAt === null &&
        props.ids.includes(message.id)
      ) {
        message.ackedAt = props.now;
        acknowledged += 1;
      }
    }
    return acknowledged;
  }
}
