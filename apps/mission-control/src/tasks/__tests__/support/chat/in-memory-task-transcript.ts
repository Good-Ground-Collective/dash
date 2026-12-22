import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type {
  NewTranscriptEntry,
  TranscriptEntry,
} from '#src/tasks/contracts/task-transcript.ts';
import type { TaskTranscriptRepository } from '#src/tasks/repositories/task-transcript/task-transcript-repository.ts';

const inMemoryTaskTranscriptPropsSchema = z.object({
  stored: z.custom<TranscriptEntry[]>((value) => Array.isArray(value)),
});

/** Transcript lines held in memory, numbered and de-duplicated as the Postgres repository does. */
export class InMemoryTaskTranscript implements TaskTranscriptRepository {
  private readonly stored: TranscriptEntry[];

  constructor(props: z.input<typeof inMemoryTaskTranscriptPropsSchema>) {
    this.stored = inMemoryTaskTranscriptPropsSchema.parse(props).stored;
  }

  async appendOwner(props: {
    taskId: string;
    text: string;
    imageIds: string[];
    now: Date;
  }): Promise<TranscriptEntry> {
    const last = Math.max(
      0,
      ...this.stored
        .filter((entry) => entry.taskId === props.taskId)
        .map((entry) => entry.seq),
    );
    const entry: TranscriptEntry = {
      id: randomUUID(),
      taskId: props.taskId,
      seq: last + 1,
      role: 'owner',
      text: props.text,
      toolName: null,
      imageIds: [...props.imageIds],
      createdAt: props.now,
    };
    this.stored.push(entry);
    return structuredClone(entry);
  }

  async store(props: {
    taskId: string;
    entries: NewTranscriptEntry[];
    now: Date;
  }): Promise<TranscriptEntry[]> {
    const added: TranscriptEntry[] = [];
    for (const entry of props.entries) {
      const taken = this.stored.some(
        (held) => held.taskId === props.taskId && held.seq === entry.seq,
      );
      if (taken) {
        continue;
      }
      const created: TranscriptEntry = {
        id: randomUUID(),
        taskId: props.taskId,
        seq: entry.seq,
        role: entry.role,
        text: entry.text,
        toolName: entry.role === 'tool' ? (entry.toolName ?? null) : null,
        imageIds: [],
        createdAt: props.now,
      };
      this.stored.push(created);
      added.push(structuredClone(created));
    }
    return added.toSorted((left, right) => left.seq - right.seq);
  }

  async page(props: {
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
      .map((entry) => structuredClone(entry));
  }
}
