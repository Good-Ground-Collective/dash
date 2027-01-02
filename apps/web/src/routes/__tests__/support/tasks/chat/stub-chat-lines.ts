import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { chatTaskId, chatThreadId } from '#support/tasks/chat/stub-chat-ids.ts';
import {
  StubChatRecords,
  type StubEntry,
} from '#support/tasks/chat/stub-chat-records.ts';
import {
  StubWaitingMessages,
  stubWaitingMessagesPropsSchema,
} from '#support/tasks/chat/stub-waiting-messages.ts';

export type StubChatLinesProps = z.input<typeof stubWaitingMessagesPropsSchema>;

/**
 * The stub chat's stored lines, with the clock that times them: lines the test and the person
 * add, those still waiting for the agent, and how often the transcript was read from its start.
 */
export class StubChatLines {
  private readonly publish: (frame: { type: string; data: object }) => void;
  private readonly waiting: StubWaitingMessages;
  private entries: StubEntry[] = [];
  private clock = 0;
  private fromStart = 0;

  constructor(props: StubChatLinesProps) {
    const valid = stubWaitingMessagesPropsSchema.parse(props);
    this.publish = valid.publish;
    this.waiting = new StubWaitingMessages(valid);
  }

  get edits(): readonly object[] {
    return this.waiting.edits;
  }

  get wholeReads(): number {
    return this.fromStart;
  }

  reset(): void {
    this.entries = [];
    this.waiting.reset();
    this.clock = 0;
    this.fromStart = 0;
  }

  /** The time of the next thing to happen in the chat. */
  tick(): string {
    this.clock += 1;
    return StubChatRecords.at(this.clock);
  }

  /** The lines as `GET .../transcript` answers them. */
  read(query: URLSearchParams) {
    const afterSeq = Number(query.get('afterSeq') ?? 0);
    if (afterSeq === 0) this.fromStart += 1;
    const limit = Number(query.get('limit') ?? this.entries.length);
    const entries = this.entries
      .filter(({ seq }) => seq > afterSeq)
      .slice(0, limit);
    return { entries, nextAfterSeq: null };
  }

  store(
    role: StubEntry['role'],
    text: string,
    options: {
      silent?: boolean;
      toolName?: string;
      imageIds?: string[];
      author?: NonNullable<StubEntry['author']>;
      delivered?: boolean;
    } = {},
  ): StubEntry {
    const entry: StubEntry = {
      id: randomUUID(),
      seq: this.entries.length + 1,
      role,
      text,
      toolName: options.toolName ?? null,
      imageIds: options.imageIds ?? [],
      createdAt: this.tick(),
      deliveredAt: null,
    };
    if (options.delivered === true) entry.deliveredAt = entry.createdAt;
    if (options.author !== undefined) {
      entry.author = options.author;
    }
    this.entries.push(entry);
    if (options.silent !== true) {
      this.publish({
        type: 'task.transcript-updated',
        data: { taskId: chatTaskId, threadId: chatThreadId, seq: entry.seq },
      });
    }
    return entry;
  }

  /** Takes the `says` control: an agent line, or with `by=` one that other person wrote. */
  says(query: URLSearchParams): void {
    const text = query.get('text') ?? '';
    const by = query.get('by');
    const silent = query.get('silent') === '1';
    if (by === null) {
      this.store('agent', text, { silent });
      return;
    }
    this.store('owner', text, {
      silent,
      author: { userId: '00000000-0000-4000-8000-0000000000e1', name: by },
      delivered: true,
    });
  }

  edit(props: { seq: number; body: string }) {
    return this.waiting.edit({
      entry: this.lineOf(props.seq),
      body: props.body,
    });
  }

  takeNext(): void {
    this.waiting.takeNext();
  }

  deliver(query: URLSearchParams): void {
    const entry = this.lineOf(Number(query.get('seq')));
    if (entry !== undefined) this.waiting.deliver(entry, this.tick());
  }

  editElsewhere(query: URLSearchParams): void {
    const entry = this.lineOf(Number(query.get('seq')));
    if (entry !== undefined) {
      this.waiting.rewrite(entry, query.get('text') ?? '');
    }
  }

  private lineOf(seq: number): StubEntry | undefined {
    return this.entries.find((entry) => entry.seq === seq);
  }
}
