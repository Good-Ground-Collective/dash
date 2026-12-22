import type {
  TaskChatReads,
  TaskChatWrites,
} from '#lib/api/tasks/http-task-chat.ts';
import type {
  ChatTask,
  TranscriptEntry,
} from '#lib/api/tasks/task-chat-contracts.ts';
import { ChatSamples } from '#lib/tasks/chat/__tests__/support/chat-samples.ts';

/** A chat backend the test fills by hand: what it has stored, and whether it refuses. */
export class FakeChatBackend implements TaskChatReads, TaskChatWrites {
  stored: TranscriptEntry[] = [];
  failing = false;
  refused: Error | null = null;
  readonly readsAfter: number[] = [];
  /** When set, a read waits for it before answering. */
  holdReads: Promise<void> | null = null;

  chat(): Promise<ChatTask> {
    return Promise.reject(new Error('The page loader reads the chat view'));
  }

  async transcriptAfter(props: {
    taskId: string;
    afterSeq: number;
  }): Promise<TranscriptEntry[]> {
    this.readsAfter.push(props.afterSeq);
    if (this.holdReads !== null) await this.holdReads;
    if (this.failing) throw new Error('down');
    return this.stored.filter(({ seq }) => seq > props.afterSeq);
  }

  send(props: { taskId: string; text: string }): Promise<TranscriptEntry> {
    if (this.refused !== null) return Promise.reject(this.refused);
    const stored = {
      ...ChatSamples.entry(this.stored.length + 1, 'owner'),
      text: props.text,
    };
    this.stored.push(stored);
    return Promise.resolve(stored);
  }
}
