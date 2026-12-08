import type { QuestionAnswerEntry } from '#lib/questions/answering/question-answer-contracts.ts';

/** Where sending a draft stands: not sent, on its way, or refused for a reason other than the question having closed. */
export type QuestionSendState = 'idle' | 'sending' | 'failed';

/** The answer a person is putting together for one ask: what each question has picked or typed so far. Read it inside a reactive scope. */
export interface QuestionDraft {
  readonly sendState: QuestionSendState;
  /** Whether a send is in flight or waiting on Retry, so the card must stay in the stack. */
  readonly pending: boolean;
  /** Whether the person has started answering: something is picked or typed, or focus is in the question. */
  readonly engaged: boolean;
  /** Whether every question in the ask has an answer. */
  readonly complete: boolean;
  /** The picks so far, or what is still missing, for the answer bar. */
  readonly summary: string;
  /** The question keys 1 to 4 go to: the one holding focus, else the first still unanswered. */
  readonly keyTarget: number;
  /** The option positions picked for the question, in option order. */
  picked(block: number): readonly number[];
  otherOpen(block: number): boolean;
  otherText(block: number): string;
  /** Picks an option of a single-choice question, closing "Other…"; toggles one of a multiSelect question. */
  pick(block: number, option: number): void;
  /** Opens or closes the free-text field; opening it on a single-choice question drops the pick. */
  toggleOther(block: number): void;
  typeOther(block: number, text: string): void;
  /** Remembers which question holds focus, `null` once focus left them all. */
  focus(block: number | null): void;
  /** One entry per question, in order, exactly as sent. */
  answers(): QuestionAnswerEntry[];
  beginSend(): void;
  endSend(): void;
  failSend(): void;
}
