import { z } from 'zod';
import type {
  TaskChatReads,
  TaskChatWrites,
} from '#lib/api/tasks/http-task-chat.ts';
import type { TranscriptEntry } from '#lib/api/tasks/task-chat-contracts.ts';
import { ChatLineStoreSvelte } from '#lib/tasks/chat/chat-line-store.svelte.ts';
import { TaskChatRefusals } from '#lib/tasks/chat/task-chat-refusals.ts';

/** What can be done with one waiting message. */
export interface WaitingMessageChanges {
  sendNow(): Promise<void>;
  /** Resolves whether there is nothing left to edit. */
  save(text: string, options: { sendNow: boolean }): Promise<boolean>;
}

export const chatWaitingMessagesSveltePropsSchema = z.object({
  taskId: z.uuid(),
  lines: z.instanceof(ChatLineStoreSvelte),
  reads: z.custom<TaskChatReads>(
    (value) => value instanceof Object && 'line' in value,
  ),
  writes: z.custom<TaskChatWrites>(
    (value) => value instanceof Object && 'edit' in value,
  ),
});

export type ChatWaitingMessagesSvelteProps = z.input<
  typeof chatWaitingMessagesSveltePropsSchema
>;

/**
 * The owner's messages the agent has yet to take in: they can be changed, or read at once, until
 * it fetches them.
 */
export class ChatWaitingMessagesSvelte {
  private readonly taskId: string;
  private readonly lines: ChatLineStoreSvelte;
  private readonly reads: TaskChatReads;
  private readonly writes: TaskChatWrites;
  private refusals = $state.raw<ReadonlyMap<number, string>>(new Map());

  constructor(props: ChatWaitingMessagesSvelteProps) {
    const valid = chatWaitingMessagesSveltePropsSchema.parse(props);
    this.taskId = valid.taskId;
    this.lines = valid.lines;
    this.reads = valid.reads;
    this.writes = valid.writes;
  }

  refusalOf(seq: number): string | null {
    return this.refusals.get(seq) ?? null;
  }

  /**
   * Sends the text as it is stored now, so a newer edit from elsewhere is never overwritten. A
   * message the agent has already fetched needs no sending, so that refusal says nothing.
   */
  async sendNow(seq: number): Promise<void> {
    const held = this.lines.at(seq);
    if (held === null || !ChatLineStoreSvelte.isWaiting(held)) return;
    this.refuse(seq, null);

    try {
      const line = await this.readLine(seq);
      if (line === null || !ChatLineStoreSvelte.isWaiting(line)) return;

      await this.change({ seq, text: line.text, sendNow: true });
    } catch (error) {
      if (TaskChatRefusals.isAlreadyTaken({ error })) return;
      this.refuse(seq, TaskChatRefusals.ofChange({ error }));
    }
  }

  async edit(
    seq: number,
    text: string,
    options: { sendNow?: boolean },
  ): Promise<boolean> {
    this.refuse(seq, null);

    try {
      await this.change({ seq, text, sendNow: options.sendNow ?? false });
      return true;
    } catch (error) {
      return this.refuseEdit({ seq, error });
    }
  }

  /** Reads the line `seq` again. A read that fails leaves it as it was. */
  async reread(seq: number): Promise<void> {
    try {
      await this.readLine(seq);
    } catch {
      return;
    }
  }

  /**
   * Reads the line `seq` as it is stored and keeps it. Answers the line now held, or `null` when
   * none is stored.
   */
  private async readLine(seq: number): Promise<TranscriptEntry | null> {
    const stored = await this.reads.line({ taskId: this.taskId, seq });
    if (stored === null) return null;

    this.lines.keep([stored]);
    return this.lines.at(seq);
  }

  /**
   * Says why an edit was not made. Resolves whether there is nothing left to edit, which is when
   * the agent already has the message.
   */
  private async refuseEdit(props: {
    seq: number;
    error: unknown;
  }): Promise<boolean> {
    const { seq, error } = props;
    this.refuse(seq, TaskChatRefusals.ofChange({ error }));
    if (!TaskChatRefusals.isAlreadyTaken({ error })) return false;

    await this.reread(seq);
    return true;
  }

  private async change(props: {
    seq: number;
    text: string;
    sendNow: boolean;
  }): Promise<void> {
    const stored = await this.writes.edit({ taskId: this.taskId, ...props });
    this.lines.keep([stored]);
  }

  private refuse(seq: number, refusal: string | null): void {
    const refusals = new Map(this.refusals);
    if (refusal === null) refusals.delete(seq);
    else refusals.set(seq, refusal);
    this.refusals = refusals;
  }
}
