import { z } from 'zod';
import { chatTaskId, chatThreadId } from '#support/tasks/chat/stub-chat-ids.ts';
import type { StubEntry } from '#support/tasks/chat/stub-chat-records.ts';

const editBodySchema = z.object({
  text: z.string().trim().min(1),
  sendNow: z.boolean().optional(),
});

export const stubWaitingMessagesPropsSchema = z.object({
  publish: z.custom<(frame: { type: string; data: object }) => void>(
    (value) => value instanceof Function,
  ),
});

export type StubWaitingMessagesProps = z.input<
  typeof stubWaitingMessagesPropsSchema
>;

interface StubEditAnswer {
  status: number;
  body: object;
}

/**
 * The stub chat's owner messages still waiting for the agent: the edits patched onto them, their
 * delivery, and the next edit refused as for a message already fetched.
 */
export class StubWaitingMessages {
  private readonly publish: (frame: { type: string; data: object }) => void;
  private taken = false;
  private patched: (z.infer<typeof editBodySchema> & { seq: number })[] = [];

  constructor(props: StubWaitingMessagesProps) {
    this.publish = stubWaitingMessagesPropsSchema.parse(props).publish;
  }

  get edits(): readonly object[] {
    return this.patched;
  }

  reset(): void {
    this.taken = false;
    this.patched = [];
  }

  takeNext(): void {
    this.taken = true;
  }

  edit(props: { entry: StubEntry | undefined; body: string }): StubEditAnswer {
    const change = editBodySchema.safeParse(JSON.parse(props.body || '{}'));
    if (!change.success) return { status: 400, body: { code: 'VALIDATION' } };

    const { entry } = props;
    if (entry?.role !== 'owner') {
      return { status: 404, body: { code: 'TASK_MESSAGE_NOT_FOUND' } };
    }

    if (this.taken || entry.deliveredAt !== null) {
      this.taken = false;
      return { status: 409, body: { code: 'TASK_MESSAGE_ALREADY_TAKEN' } };
    }

    this.patched.push({ seq: entry.seq, ...change.data });
    this.rewrite(entry, change.data.text);
    return { status: 200, body: entry };
  }

  rewrite(entry: StubEntry, text: string): void {
    entry.text = text;
    this.publish({
      type: 'task.message-edited',
      data: { taskId: chatTaskId, threadId: chatThreadId, seq: entry.seq },
    });
  }

  deliver(entry: StubEntry, at: string): void {
    entry.deliveredAt = at;
    this.publish({
      type: 'task.message-delivered',
      data: { taskId: chatTaskId, threadId: chatThreadId, seqs: [entry.seq] },
    });
  }
}
