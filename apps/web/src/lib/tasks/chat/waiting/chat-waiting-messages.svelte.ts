import { z } from 'zod';
import type {
  TaskChatReads,
  TaskChatWrites,
} from '#lib/api/tasks/http-task-chat.ts';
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
   * A message the agent has already fetched needs no sending, so that refusal says nothing.
   */
  async sendNow(seq: number): Promise<void> {
    const line = this.lines.at(seq);
    if (line === null || !ChatLineStoreSvelte.isWaiting(line)) return;
    this.refuse(seq, null);
    try {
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
      this.refuse(seq, TaskChatRefusals.ofChange({ error }));
      if (!TaskChatRefusals.isAlreadyTaken({ error })) return false;
      await this.reread(seq);
      return true;
    }
  }

  /** Reads the line `seq` again. A read that fails leaves it as it was. */
  async reread(seq: number): Promise<void> {
    try {
      const line = await this.reads.line({ taskId: this.taskId, seq });
      if (line !== null) this.lines.keep([line]);
    } catch {
      return;
    }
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
