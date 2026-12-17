import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import type { DeliveredEnvelope } from '#src/services/open-questions/delivered-envelope.js';
import {
  awaitVerdictLifetimeMs,
  openQuestionLifetimeMs,
} from '#src/services/open-questions/open-question-lifetime.js';
import { VerdictKey } from '#src/services/open-questions/verdict-key.js';

const openQuestionsPropsSchema = z.object({
  filePath: z.string().startsWith('/'),
});

interface SavedOpenQuestions {
  questionIds: string[];
  pendingAckIds: string[];
  openedAtMs: Record<string, number>;
  awaitingVerdicts?: Record<string, number>;
}

export type OpenQuestionsProps = z.input<typeof openQuestionsPropsSchema>;

const openQuestionsFileSchema = jsonLineSchema.pipe(
  z.object({
    questionIds: z.array(z.uuid()),
    pendingAckIds: z.array(z.uuid()).default([]),
    openedAtMs: z.record(z.string(), z.number()).default({}),
    awaitingVerdicts: z.record(z.string(), z.number()).default({}),
  }),
);

/**
 * The questions an agent has asked through the relay that nobody has settled yet, the ones whose
 * answer is in the inbox but not yet acknowledged to Mission Control, and the artifact versions
 * delivered whose verdict has not arrived. While any of them holds an entry the relay keeps running:
 * to fetch the answer or verdict, or to repeat the acknowledgement.
 */
export interface OpenQuestions {
  /** How many questions are open. */
  readonly size: number;
  /** How many artifact versions have been delivered and await their verdict, for up to two minutes each. */
  readonly awaitingVerdictSize: number;
  /** How many inbox items (answers, verdicts, comments) are written and still await acknowledgement. */
  readonly pendingAckSize: number;
  /** The ids whose acknowledgement is still to be sent or confirmed: a question id for an answer, the envelope id for any other inbox item. */
  readonly pendingAckIds: readonly string[];
  /** Replaces what is held with what was last saved; a missing or damaged file means none are open. A verdict key that is not an artifact version is skipped without dropping the rest. */
  load(): Promise<void>;
  /** Opens the question when Mission Control took an `agent.question`, closes it when the agent's own `agent.answer` was taken, and starts awaiting the verdict when it took an `agent.artifact`. */
  noteDelivered(envelope: DeliveredEnvelope): void;
  /** Ends the wait for the verdict on the artifact version `key` names (see `VerdictKey`) because the verdict was handled. */
  verdictArrived(key: string): void;
  /** Ends the wait for the artifact version `key` names because Mission Control refused it as invalid, so no verdict is coming. */
  artifactRefused(key: string): void;
  /** Closes the question without an acknowledgement owed, because the agent answered it itself. */
  settle(questionId: string): void;
  /** Closes the question, open or not, and owes Mission Control an acknowledgement, because its answer is dealt with locally. */
  moveToPendingAck(questionId: string): void;
  /** Forgets acknowledgements Mission Control has confirmed, as delivered or already ignored. */
  dropPendingAck(questionIds: readonly string[]): void;
  /** Drops the questions open longer than the await timeout plus its margin and returns their ids; an answer that still arrives for one is handled as for any other question. Also drops, without returning them, the artifacts awaited longer than two minutes; a verdict that still arrives is handled as for any other. */
  expire(): readonly string[];
  /** Writes the set if it changed since it was loaded or last saved. */
  save(): Promise<void>;
}

/** Open questions kept in one JSON file, `{"questionIds": [...], "pendingAckIds": [...], "openedAtMs": {"<id>": <epoch ms>}, "awaitingVerdicts": {"<artifactId>.v<version>": <epoch ms>}}`, where a question with no `openedAtMs` entry counts as opened when the file was loaded, `awaitingVerdicts` is left out while no verdict is awaited and an entry whose key is not an artifact version is skipped alone, replaced atomically so a killed relay leaves it whole. */
export class FileOpenQuestions implements OpenQuestions {
  private readonly filePath: string;
  private readonly opened = new Map<string, number>();
  private readonly pending = new Set<string>();
  private readonly awaitingSince = new Map<string, number>();
  private unsaved = false;

  constructor(props: OpenQuestionsProps) {
    this.filePath = openQuestionsPropsSchema.parse(props).filePath;
  }

  get size(): number {
    return this.opened.size;
  }

  get awaitingVerdictSize(): number {
    return this.awaitingSince.size;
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
    this.awaitingSince.clear();
    this.unsaved = false;
    if (parsed.success) {
      for (const id of parsed.data.questionIds) {
        const openedAt = parsed.data.openedAtMs[id];

        this.opened.set(id, openedAt ?? loadedAt);
        this.unsaved ||= openedAt === undefined;
      }
      parsed.data.pendingAckIds.forEach((id) => this.pending.add(id));
      for (const [key, since] of Object.entries(parsed.data.awaitingVerdicts)) {
        if (VerdictKey.PATTERN.test(key)) {
          this.awaitingSince.set(key, since);
        }
      }
    }
  }

  noteDelivered(envelope: DeliveredEnvelope): void {
    if (envelope.kind === 'agent.question') {
      this.open(envelope.id);
    } else if (envelope.kind === 'agent.answer') {
      this.settle(envelope.payload.questionId);
    } else {
      this.awaitVerdict(
        VerdictKey.of(envelope.payload.artifactId, envelope.payload.version),
      );
    }
  }

  verdictArrived(key: string): void {
    this.endWait(key);
  }

  artifactRefused(key: string): void {
    this.endWait(key);
  }

  settle(questionId: string): void {
    if (this.opened.delete(questionId)) {
      this.unsaved = true;
    }
  }

  expire(): readonly string[] {
    this.expireVerdicts();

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

    const content: SavedOpenQuestions = {
      questionIds: [...this.opened.keys()],
      pendingAckIds: [...this.pending],
      openedAtMs: Object.fromEntries(this.opened),
    };
    if (this.awaitingSince.size > 0) {
      content.awaitingVerdicts = Object.fromEntries(this.awaitingSince);
    }

    await mkdir(path.dirname(this.filePath), { recursive: true });
    await writeFile(temporary, JSON.stringify(content));
    await rename(temporary, this.filePath);
    this.unsaved = false;
  }

  private endWait(key: string): void {
    if (this.awaitingSince.delete(key)) {
      this.unsaved = true;
    }
  }

  private awaitVerdict(key: string): void {
    if (!this.awaitingSince.has(key)) {
      this.awaitingSince.set(key, Date.now());
      this.unsaved = true;
    }
  }

  private expireVerdicts(): void {
    const expiredBefore = Date.now() - awaitVerdictLifetimeMs;

    for (const [key, since] of this.awaitingSince) {
      if (since < expiredBefore) {
        this.awaitingSince.delete(key);
        this.unsaved = true;
      }
    }
  }

  private open(questionId: string): void {
    if (!this.opened.has(questionId)) {
      this.opened.set(questionId, Date.now());
      this.unsaved = true;
    }
  }
}
