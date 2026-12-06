import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import type { DeliveredEnvelope } from '#src/services/open-questions/delivered-envelope.js';
import { openQuestionLifetimeMs } from '#src/services/open-questions/open-question-lifetime.js';

const openQuestionsPropsSchema = z.object({
  filePath: z.string().startsWith('/'),
});

export type OpenQuestionsProps = z.input<typeof openQuestionsPropsSchema>;

const openQuestionsFileSchema = jsonLineSchema.pipe(
  z.object({
    questionIds: z.array(z.uuid()),
    pendingAckIds: z.array(z.uuid()).default([]),
    openedAtMs: z.record(z.string(), z.number()).default({}),
  }),
);

/**
 * The questions an agent has asked through the relay that nobody has settled yet, and the ones whose
 * answer is in the inbox but not yet acknowledged to Mission Control. While either set holds an id
 * the relay keeps running: to fetch the answer, or to repeat the acknowledgement.
 */
export interface OpenQuestions {
  /** How many questions are open. */
  readonly size: number;
  /** How many inbox items (answers, verdicts, comments) are written and still await acknowledgement. */
  readonly pendingAckSize: number;
  /** The ids whose acknowledgement is still to be sent or confirmed: a question id for an answer, the envelope id for any other inbox item. */
  readonly pendingAckIds: readonly string[];
  /** Replaces what is held with what was last saved; a missing or damaged file means none are open. */
  load(): Promise<void>;
  /** Opens the question when Mission Control took an `agent.question`, and closes it when the agent's own `agent.answer` was taken. */
  noteDelivered(envelope: DeliveredEnvelope): void;
  /** Closes the question without an acknowledgement owed, because the agent answered it itself. */
  settle(questionId: string): void;
  /** Closes the question, open or not, and owes Mission Control an acknowledgement, because its answer is dealt with locally. */
  moveToPendingAck(questionId: string): void;
  /** Forgets acknowledgements Mission Control has confirmed, as delivered or already ignored. */
  dropPendingAck(questionIds: readonly string[]): void;
  /** Drops the questions open longer than the await timeout plus its margin and returns their ids; an answer that still arrives for one is handled as for any other question. */
  expire(): readonly string[];
  /** Writes the set if it changed since it was loaded or last saved. */
  save(): Promise<void>;
}

/** Open questions kept in one JSON file, `{"questionIds": [...], "pendingAckIds": [...], "openedAtMs": {"<id>": <epoch ms>}}`, where a question with no `openedAtMs` entry counts as opened when the file was loaded, replaced atomically so a killed relay leaves it whole. */
export class FileOpenQuestions implements OpenQuestions {
  private readonly filePath: string;
  private readonly opened = new Map<string, number>();
  private readonly pending = new Set<string>();
  private unsaved = false;

  constructor(props: OpenQuestionsProps) {
    this.filePath = openQuestionsPropsSchema.parse(props).filePath;
  }

  get size(): number {
    return this.opened.size;
  }

  get pendingAckSize(): number {
    return this.pending.size;
  }

  get pendingAckIds(): readonly string[] {
    return [...this.pending];
  }

  async load(): Promise<void> {
    const text = await readFile(this.filePath, 'utf8').catch(() => undefined);
    const parsed = openQuestionsFileSchema.safeParse(text);

    const loadedAt = Date.now();

    this.opened.clear();
    this.pending.clear();
    this.unsaved = false;
    if (parsed.success) {
      for (const id of parsed.data.questionIds) {
        const openedAt = parsed.data.openedAtMs[id];

        this.opened.set(id, openedAt ?? loadedAt);
        this.unsaved ||= openedAt === undefined;
      }
      parsed.data.pendingAckIds.forEach((id) => this.pending.add(id));
    }
  }

  noteDelivered(envelope: DeliveredEnvelope): void {
    if (envelope.kind === 'agent.question') {
      this.open(envelope.id);
    } else {
      this.settle(envelope.payload.questionId);
    }
  }

  settle(questionId: string): void {
    if (this.opened.delete(questionId)) {
      this.unsaved = true;
    }
  }

  expire(): readonly string[] {
    const expiredBefore = Date.now() - openQuestionLifetimeMs;
    const expired = [...this.opened]
      .filter(([, openedAt]) => openedAt < expiredBefore)
      .map(([id]) => id);

    expired.forEach((id) => this.opened.delete(id));
    if (expired.length > 0) {
      this.unsaved = true;
    }
    return expired;
  }

  moveToPendingAck(questionId: string): void {
    this.settle(questionId);
    if (!this.pending.has(questionId)) {
      this.pending.add(questionId);
      this.unsaved = true;
    }
  }

  dropPendingAck(questionIds: readonly string[]): void {
    for (const questionId of questionIds) {
      if (this.pending.delete(questionId)) {
        this.unsaved = true;
      }
    }
  }

  async save(): Promise<void> {
    if (!this.unsaved) {
      return;
    }
    const temporary = `${this.filePath}.${process.pid}.tmp`;

    await mkdir(path.dirname(this.filePath), { recursive: true });
    await writeFile(
      temporary,
      JSON.stringify({
        questionIds: [...this.opened.keys()],
        pendingAckIds: [...this.pending],
        openedAtMs: Object.fromEntries(this.opened),
      }),
    );
    await rename(temporary, this.filePath);
    this.unsaved = false;
  }

  private open(questionId: string): void {
    if (!this.opened.has(questionId)) {
      this.opened.set(questionId, Date.now());
      this.unsaved = true;
    }
  }
}
