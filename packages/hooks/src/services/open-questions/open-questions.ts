import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import type { DeliveredEnvelope } from '#src/services/open-questions/delivered-envelope.js';

const openQuestionsPropsSchema = z.object({
  filePath: z.string().startsWith('/'),
});

export type OpenQuestionsProps = z.input<typeof openQuestionsPropsSchema>;

const openQuestionsFileSchema = jsonLineSchema.pipe(
  z.object({ questionIds: z.array(z.uuid()) }),
);

/**
 * The questions an agent has asked through the relay that nobody has settled yet. While any is open
 * the relay keeps running to fetch its answer.
 */
export interface OpenQuestions {
  /** How many questions are open. */
  readonly size: number;
  /** Replaces what is held with what was last saved; a missing or damaged file means none are open. */
  load(): Promise<void>;
  /** Opens the question when Mission Control took an `agent.question`, and closes it when the agent's own `agent.answer` was taken. */
  noteDelivered(envelope: DeliveredEnvelope): void;
  /** Closes the question because its answer has been written to the inbox. */
  settle(questionId: string): void;
  /** Writes the set if it changed since it was loaded or last saved. */
  save(): Promise<void>;
}

/** Open questions kept in one JSON file, `{"questionIds": [...]}`, replaced atomically so a killed relay leaves it whole. */
export class FileOpenQuestions implements OpenQuestions {
  private readonly filePath: string;
  private readonly ids = new Set<string>();
  private unsaved = false;

  constructor(props: OpenQuestionsProps) {
    this.filePath = openQuestionsPropsSchema.parse(props).filePath;
  }

  get size(): number {
    return this.ids.size;
  }

  async load(): Promise<void> {
    const text = await readFile(this.filePath, 'utf8').catch(() => undefined);
    const parsed = openQuestionsFileSchema.safeParse(text);

    this.ids.clear();
    for (const id of parsed.success ? parsed.data.questionIds : []) {
      this.ids.add(id);
    }
    this.unsaved = false;
  }

  noteDelivered(envelope: DeliveredEnvelope): void {
    if (envelope.kind === 'agent.question') {
      this.open(envelope.id);
    } else {
      this.settle(envelope.payload.questionId);
    }
  }

  settle(questionId: string): void {
    if (this.ids.delete(questionId)) {
      this.unsaved = true;
    }
  }

  async save(): Promise<void> {
    if (!this.unsaved) {
      return;
    }
    const temporary = `${this.filePath}.${process.pid}.tmp`;

    await mkdir(path.dirname(this.filePath), { recursive: true });
    await writeFile(temporary, JSON.stringify({ questionIds: [...this.ids] }));
    await rename(temporary, this.filePath);
    this.unsaved = false;
  }

  private open(questionId: string): void {
    if (!this.ids.has(questionId)) {
      this.ids.add(questionId);
      this.unsaved = true;
    }
  }
}
