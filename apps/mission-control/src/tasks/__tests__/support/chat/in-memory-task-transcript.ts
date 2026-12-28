import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  ChatMessage,
  NewTranscriptEntry,
  TranscriptEntry,
} from '#src/tasks/contracts/task-transcript.ts';
import type { TaskTranscriptRepository } from '#src/tasks/repositories/task-transcript/task-transcript-repository.ts';

/** A transcript line with the number its bench gave it, which owner lines do not have. */
export type HeldTranscriptLine = Omit<
  TranscriptEntry,
  'author' | 'sendNow' | 'servedAt' | 'ackedAt'
> & {
  claimId: string | null;
  benchSeq: number | null;
};

const inMemoryTaskTranscriptPropsSchema = z.object({
  stored: z.custom<HeldTranscriptLine[]>((value) => Array.isArray(value)),
  messages: z.custom<ChatMessage[]>((value) => Array.isArray(value)),
  people: z.custom<Map<string, string>>((value) => value instanceof Map),
});

/** Transcript lines held in memory, numbered and de-duplicated as the Postgres repository does. The owner's lines are written through the message twin, which asks this one to number them. */
export class InMemoryTaskTranscript implements TaskTranscriptRepository {
  private readonly stored: HeldTranscriptLine[];

  private readonly messages: ChatMessage[];
  private readonly people: Map<string, string>;

  constructor(props: z.input<typeof inMemoryTaskTranscriptPropsSchema>) {
    const parsed = inMemoryTaskTranscriptPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.messages = parsed.messages;
    this.people = parsed.people;
  }

  /** The person as a line names them, or `null` when there is none. */
  authorOf(userId: string | null): TranscriptEntry['author'] {
    const name = userId === null ? undefined : this.people.get(userId);
    return userId === null || name === undefined ? null : { userId, name };
  }

  /** Adds the owner's line after the task's last, as recording an owner message does. */
  appendOwner(props: {
    taskId: string;
    text: string;
    imageIds: string[];
    now: Date;
  }): TranscriptEntry {
    const line = this.append({
      taskId: props.taskId,
      claimId: null,
      benchSeq: null,
      role: 'owner',
      text: props.text,
      toolName: null,
      imageIds: [...props.imageIds],
      now: props.now,
    });
    return this.entryOf(line);
  }

  /** Gives the owner's line numbered `seq` new text, as editing a waiting message does. */
  rewriteOwner(props: {
    taskId: string;
    seq: number;
    text: string;
  }): TranscriptEntry | null {
    const line = this.stored.find(
      (held) =>
        held.taskId === props.taskId &&
        held.seq === props.seq &&
        held.role === 'owner',
    );
    if (line === undefined) {
      return null;
    }
    line.text = props.text;
    return this.entryOf(line);
  }

  async store(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
    entries: NewTranscriptEntry[];
    now: Date;
  }): Promise<TranscriptEntry[]> {
    const fresh = [
      ...new Map(props.entries.map((entry) => [entry.seq, entry])).values(),
    ]
      .filter(
        (entry) =>
          !this.stored.some(
            (held) =>
              held.taskId === props.taskId &&
              held.claimId === props.claimId &&
              held.benchSeq === entry.seq,
          ),
      )
      .toSorted((left, right) => left.seq - right.seq);

    return fresh.map((entry) =>
      this.entryOf(
        this.append({
          taskId: props.taskId,
          claimId: props.claimId,
          benchSeq: entry.seq,
          role: entry.role,
          text: entry.text,
          toolName: entry.role === 'tool' ? (entry.toolName ?? null) : null,
          imageIds: [],
          now: props.now,
        }),
      ),
    );
  }

  async page(props: {
    workspaceId: string;
    taskId: string;
    afterSeq: number;
    limit: number;
  }): Promise<TranscriptEntry[]> {
    return this.stored
      .filter(
        (entry) => entry.taskId === props.taskId && entry.seq > props.afterSeq,
      )
      .toSorted((left, right) => left.seq - right.seq)
      .slice(0, props.limit)
      .map((entry) => this.entryOf(entry));
  }

  private append(props: {
    taskId: string;
    claimId: string | null;
    benchSeq: number | null;
    role: TranscriptEntry['role'];
    text: string;
    toolName: string | null;
    imageIds: string[];
    now: Date;
  }): HeldTranscriptLine {
    const last = Math.max(
      0,
      ...this.stored
        .filter((held) => held.taskId === props.taskId)
        .map((held) => held.seq),
    );
    const line: HeldTranscriptLine = {
      id: randomUUID(),
      taskId: props.taskId,
      seq: last + 1,
      claimId: props.claimId,
      benchSeq: props.benchSeq,
      role: props.role,
      text: props.text,
      toolName: props.toolName,
      imageIds: props.imageIds,
      createdAt: props.now,
    };
    this.stored.push(line);
    return line;
  }

  private entryOf(line: HeldTranscriptLine): TranscriptEntry {
    const message = this.messages.find(
      (held) => held.taskId === line.taskId && held.seq === line.seq,
    );
    return structuredClone({
      id: line.id,
      taskId: line.taskId,
      seq: line.seq,
      role: line.role,
      text: line.text,
      toolName: line.toolName,
      imageIds: line.imageIds,
      createdAt: line.createdAt,
      author: this.authorOf(message?.authorUserId ?? null),
      sendNow: message?.sendNow ?? null,
      servedAt: message?.servedAt ?? null,
      ackedAt: message?.ackedAt ?? null,
    });
  }
}
