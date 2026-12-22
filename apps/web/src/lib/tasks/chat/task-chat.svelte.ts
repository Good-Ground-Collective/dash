import { z } from 'zod';
import type {
  TaskChatReads,
  TaskChatWrites,
} from '#lib/api/tasks/http-task-chat.ts';
import type { TranscriptEntry } from '#lib/api/tasks/task-chat-contracts.ts';
import type { LiveEventStream } from '#lib/live/live-event-stream.ts';
import { TaskChatLiveEvents } from '#lib/tasks/chat/task-chat-live-events.ts';
import { TaskChatRefusals } from '#lib/tasks/chat/task-chat-refusals.ts';

export const taskChatSveltePropsSchema = z.object({
  taskId: z.uuid(),
  initial: z
    .array(z.custom<TranscriptEntry>())
    .describe('The lines the page was rendered with, oldest first.'),
  reads: z.custom<TaskChatReads>(
    (value) => value instanceof Object && 'transcriptAfter' in value,
  ),
  writes: z.custom<TaskChatWrites>(
    (value) => value instanceof Object && 'send' in value,
  ),
});

export type TaskChatSvelteProps = z.input<typeof taskChatSveltePropsSchema>;

/** A message the owner sent that Mission Control has not yet stored. */
export interface UnsentMessage {
  key: number;
  text: string;
}

/**
 * One chat as its page shows it: the stored lines in order, the text the agent is writing now, and the owner's messages on their way. Streamed text lives here and nowhere else; only a finished line, announced by `task.transcript-updated`, makes the page read the transcript again, and the stored line replaces what was streamed. Read the properties inside a reactive scope.
 */
export class TaskChatSvelte {
  private readonly taskId: string;
  private readonly reads: TaskChatReads;
  private readonly writes: TaskChatWrites;
  private held = $state.raw<readonly TranscriptEntry[]>([]);
  private streamedText = $state('');
  private unsentMessages = $state.raw<readonly UnsentMessage[]>([]);
  private refusedWith = $state<string | null>(null);
  private readThrough: number;
  private unsentCount = 0;

  constructor(props: TaskChatSvelteProps) {
    const valid = taskChatSveltePropsSchema.parse(props);
    this.taskId = valid.taskId;
    this.reads = valid.reads;
    this.writes = valid.writes;
    this.held = TaskChatSvelte.inOrder(valid.initial);
    this.readThrough = this.held.at(-1)?.seq ?? 0;
  }

  /** The stored lines, oldest first. */
  get entries(): readonly TranscriptEntry[] {
    return this.held;
  }

  /** The agent's text so far in the line it is still writing, or an empty string. */
  get streaming(): string {
    return this.streamedText;
  }

  /** Messages sent and not yet stored, oldest first. */
  get unsent(): readonly UnsentMessage[] {
    return this.unsentMessages;
  }

  /** Why the last message was not taken, or `null`. */
  get refusal(): string | null {
    return this.refusedWith;
  }

  /** Follows the chat's live events, and reads the transcript whenever the stream opens, the first time included: the stream does not replay, so a line stored between the page's read and the subscription would otherwise go unseen. Returns the function that stops following. */
  follow(stream: LiveEventStream): () => void {
    const stops = [
      stream.subscribe({
        definition: TaskChatLiveEvents.TEXT_DELTA,
        onEvent: ({ taskId, text }) => {
          if (taskId === this.taskId) this.streamedText += text;
        },
      }),
      stream.subscribe({
        definition: TaskChatLiveEvents.TRANSCRIPT_UPDATED,
        onEvent: ({ taskId }) => {
          if (taskId === this.taskId) void this.refresh();
        },
        onOpen: ({ reconnected }) => {
          if (reconnected) this.streamedText = '';
          void this.refresh();
        },
      }),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }

  /** Reads the lines stored since the last read. A line that arrives with a finished agent text replaces the text streamed before the read began; text that arrived during the read stays. A read that fails leaves the chat as it was. */
  async refresh(): Promise<void> {
    const streamedBefore = this.streamedText.length;
    try {
      const added = await this.reads.transcriptAfter({
        taskId: this.taskId,
        afterSeq: this.readThrough,
      });
      if (added.length === 0) return;
      this.readThrough = Math.max(
        this.readThrough,
        ...added.map(({ seq }) => seq),
      );
      this.held = TaskChatSvelte.inOrder([...this.held, ...added]);
      if (added.some(({ role }) => role === 'agent')) {
        this.streamedText = this.streamedText.slice(streamedBefore);
      }
    } catch {
      return;
    }
  }

  /** Says `text` in the chat. The message shows at once, and resolves whether Mission Control took it, which is when it is a stored line. A refused message leaves its reason in `refusal`. */
  async send(text: string): Promise<boolean> {
    const key = ++this.unsentCount;
    this.unsentMessages = [...this.unsentMessages, { key, text }];
    this.refusedWith = null;
    try {
      const stored = await this.writes.send({ taskId: this.taskId, text });
      this.held = TaskChatSvelte.inOrder([...this.held, stored]);
      return true;
    } catch (error) {
      this.refusedWith = TaskChatRefusals.of({ error });
      return false;
    } finally {
      this.unsentMessages = this.unsentMessages.filter(
        (message) => message.key !== key,
      );
    }
  }

  private static inOrder(
    entries: readonly TranscriptEntry[],
  ): readonly TranscriptEntry[] {
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    return [...byId.values()].toSorted((a, b) => a.seq - b.seq);
  }
}
