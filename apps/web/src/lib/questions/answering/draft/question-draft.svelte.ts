import { z } from 'zod';
import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
import type { QuestionAnswerEntry } from '#lib/questions/answering/question-answer-contracts.ts';
import { QuestionAnswerWording } from '#lib/questions/answering/draft/question-answer-wording.ts';
import type {
  QuestionDraft,
  QuestionSendState,
} from '#lib/questions/answering/draft/question-draft.ts';

export const questionDraftSveltePropsSchema = z.object({
  ask: z.custom<NeedsYouAsk>(
    (value) => value instanceof Object && 'questions' in value,
  ),
});

export type QuestionDraftSvelteProps = z.input<
  typeof questionDraftSveltePropsSchema
>;

const maxOtherLength = 4000;

interface OtherField {
  open: boolean;
  text: string;
}

/** Holds a person's picks for one ask, keeping them while they step to another card and back, or while a send fails. */
export class QuestionDraftSvelte implements QuestionDraft {
  private readonly ask: NeedsYouAsk;
  private picks = $state<number[][]>([]);
  private others = $state<OtherField[]>([]);
  private focused = $state<number | null>(null);
  private state = $state<QuestionSendState>('idle');

  constructor(props: QuestionDraftSvelteProps) {
    this.ask = questionDraftSveltePropsSchema.parse(props).ask;
    this.picks = this.ask.questions.map(() => []);
    this.others = this.ask.questions.map(() => ({ open: false, text: '' }));
  }

  get sendState(): QuestionSendState {
    return this.state;
  }

  get pending(): boolean {
    return this.state !== 'idle';
  }

  get engaged(): boolean {
    return (
      this.focused !== null ||
      this.picks.some((picked) => picked.length > 0) ||
      this.others.some((other) => other.open)
    );
  }

  get complete(): boolean {
    return this.entries().every((entry) => entry !== null);
  }

  get summary(): string {
    return QuestionAnswerWording.summary({
      ask: this.ask,
      entries: this.entries(),
    });
  }

  get keyTarget(): number {
    if (this.focused !== null && this.focused < this.ask.questions.length) {
      return this.focused;
    }
    const unanswered = this.entries().findIndex((entry) => entry === null);
    return unanswered === -1 ? 0 : unanswered;
  }

  picked(block: number): readonly number[] {
    return this.picks[block] ?? [];
  }

  otherOpen(block: number): boolean {
    return this.others[block]?.open ?? false;
  }

  otherText(block: number): string {
    return this.others[block]?.text ?? '';
  }

  pick(block: number, option: number): void {
    const question = this.ask.questions[block];
    const current = this.picks[block];
    const other = this.others[block];
    if (
      question === undefined ||
      current === undefined ||
      other === undefined ||
      option < 0 ||
      option >= question.options.length
    ) {
      return;
    }

    if (question.multiSelect) {
      this.picks[block] = current.includes(option)
        ? current.filter((position) => position !== option)
        : [...current, option].toSorted((left, right) => left - right);
      return;
    }
    this.picks[block] = [option];
    other.open = false;
    other.text = '';
  }

  toggleOther(block: number): void {
    const question = this.ask.questions[block];
    const other = this.others[block];
    if (question === undefined || other === undefined) return;

    if (other.open) {
      other.open = false;
      other.text = '';
      return;
    }
    other.open = true;
    if (!question.multiSelect) this.picks[block] = [];
  }

  typeOther(block: number, text: string): void {
    const other = this.others[block];
    if (other !== undefined) other.text = text.slice(0, maxOtherLength);
  }

  focus(block: number | null): void {
    this.focused = block;
  }

  answers(): QuestionAnswerEntry[] {
    return this.ask.questions.map((_, block) => {
      const picked = this.picked(block);
      const text = this.typed(block);
      const selected = picked.flatMap(
        (option) => this.ask.questions[block]?.options[option]?.label ?? [],
      );
      return text === null ? { selected } : { selected, other: text };
    });
  }

  beginSend(): void {
    this.state = 'sending';
  }

  endSend(): void {
    this.state = 'idle';
  }

  failSend(): void {
    this.state = 'failed';
  }

  private entries(): (QuestionAnswerEntry | null)[] {
    return this.answers().map((entry) =>
      entry.selected.length === 0 && entry.other === undefined ? null : entry,
    );
  }

  private typed(block: number): string | null {
    const other = this.others[block];
    const text = other?.open === true ? other.text.trim() : '';
    return text === '' ? null : text;
  }
}
