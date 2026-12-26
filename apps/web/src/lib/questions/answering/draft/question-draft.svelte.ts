import { z } from 'zod';
import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
import type {
  QuestionAnswerEntry,
  QuestionDecision,
} from '#lib/questions/answering/question-answer-contracts.ts';
import { QuestionAnswerWording } from '#lib/questions/answering/draft/question-answer-wording.ts';
import { PermissionWording } from '#lib/questions/permission/permission-wording.ts';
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
  private chosen = $state<QuestionDecision['behavior'] | null>(null);
  private noted = $state('');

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

  get complete(): boolean {
    if (this.ask.permission !== undefined) return this.chosen !== null;
    return this.entries().every((entry) => entry !== null);
  }

  get choice(): QuestionDecision['behavior'] | null {
    return this.ask.permission === undefined ? null : this.chosen;
  }

  get note(): string {
    return this.noted;
  }

  get decision(): QuestionDecision | null {
    if (this.chosen === null || this.ask.permission === undefined) return null;

    const note = this.noted.trim();
    return this.chosen === 'deny' && note !== ''
      ? { behavior: 'deny', note }
      : { behavior: this.chosen };
  }

  get summary(): string {
    if (this.ask.permission !== undefined) {
      return PermissionWording.summary(this.chosen);
    }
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

  choose(props: { block: number; option: number; note: string }): void {
    const { block, option, note } = props;
    if (this.ask.questions[block]?.multiSelect !== false) return;
    this.pick(block, option);

    const other = this.others[block];
    if (other === undefined || note.trim() === '') return;
    other.open = true;
    this.typeOther(block, note);
  }

  focus(block: number | null): void {
    this.focused = block;
  }

  decide(choice: QuestionDecision['behavior'] | null): void {
    if (this.ask.permission === undefined) return;
    this.chosen = choice;
    if (choice !== 'deny') this.noted = '';
  }

  typeNote(text: string): void {
    if (this.ask.permission !== undefined) {
      this.noted = text.slice(0, PermissionWording.NOTE_LIMIT);
    }
  }

  answers(): QuestionAnswerEntry[] {
    if (this.ask.permission !== undefined) return [];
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
