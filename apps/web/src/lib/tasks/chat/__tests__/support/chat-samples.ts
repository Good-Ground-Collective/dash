import type {
  TaskChatReads,
  TaskChatWrites,
} from '#lib/api/tasks/http-task-chat.ts';
import type {
  ChatTask,
  TranscriptEntry,
} from '#lib/api/tasks/task-chat-contracts.ts';
import type {
  LiveEventStream,
  LiveOpen,
  LiveSubscription,
} from '#lib/live/live-event-stream.ts';

export const taskId = '10000000-0000-4000-8000-0000000000c1';
export const threadId = '20000000-0000-4000-8000-0000000000c1';

/** Lines for chat tests: line `seq` is said by the role given, with text naming it. */
export class ChatSamples {
  static entry(
    seq: number,
    role: TranscriptEntry['role'] = 'agent',
  ): TranscriptEntry {
    return {
      id: `40000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
      seq,
      role,
      text: `line ${seq}`,
      toolName: role === 'tool' ? 'Read' : null,
      createdAt: '2026-12-05T10:00:00.000Z',
    };
  }
}

/** A chat backend the test fills by hand: what it has stored, and whether it refuses. */
export class FakeChatBackend implements TaskChatReads, TaskChatWrites {
  stored: TranscriptEntry[] = [];
  failing = false;
  refused: Error | null = null;
  readonly readsAfter: number[] = [];

  chat(): Promise<ChatTask> {
    return Promise.reject(new Error('The page loader reads the chat view'));
  }

  transcriptAfter(props: {
    taskId: string;
    afterSeq: number;
  }): Promise<TranscriptEntry[]> {
    this.readsAfter.push(props.afterSeq);
    if (this.failing) return Promise.reject(new Error('down'));
    return Promise.resolve(
      this.stored.filter(({ seq }) => seq > props.afterSeq),
    );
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

/** What a chat event carries: the chat it is for, and what happened in it. */
export interface ChatEventPayload {
  taskId: string;
  threadId: string;
  text?: string;
  seq?: number;
}

/** A stream the test opens and publishes on by hand, routing each event by its name. */
export class ChatHandStream implements LiveEventStream {
  private readonly opens: ((opened: LiveOpen) => void)[] = [];
  private readonly handlers = new Map<
    string,
    ((payload: ChatEventPayload) => void)[]
  >();

  subscribe<T>(subscription: LiveSubscription<T>): () => void {
    if (subscription.onOpen !== undefined) this.opens.push(subscription.onOpen);
    const { name, schema } = subscription.definition;
    const handler = (payload: ChatEventPayload): void =>
      subscription.onEvent(schema.parse(payload));
    this.handlers.set(name, [...(this.handlers.get(name) ?? []), handler]);
    return () => undefined;
  }

  open(reconnected: boolean): void {
    for (const opened of this.opens) opened({ reconnected });
  }

  publish(name: string, payload: ChatEventPayload): void {
    for (const handler of this.handlers.get(name) ?? []) handler(payload);
  }
}
