import type { QuestionClosedState } from '#lib/questions/answering/question-answer-contracts.ts';

/** A question that stopped needing an answer, kept so its card can say why while it leaves. */
export interface ClosedQuestion {
  state: QuestionClosedState;
  /** Why it was withdrawn, known only from `question.closed`. */
  reason: 'away-off' | 'agent' | null;
  /** When this tab learned the question had closed. */
  closedAt: Date;
  /** Whether the card's few seconds on show are over. */
  leaving: boolean;
}

/** The questions that closed somewhere other than in this viewer's own send. Read `closing` inside a reactive scope. */
export interface QuestionClosings {
  /** `null` while the question is open as far as this tab knows. */
  closing(questionId: string): ClosedQuestion | null;
  /** Notes that this tab is sending an answer, so the `answeredIn: dash` close that follows is its own and says nothing to the card. */
  markSent(questionId: string): void;
  /** Whether this tab sent, or is sending, an answer to the question. */
  sentFromHere(questionId: string): boolean;
  /** Takes the note back, as the answer never went through. */
  unmarkSent(questionId: string): void;
  /** Records how a question ended, as a 409 told it, unless it already closed. */
  recordClosed(props: {
    questionId: string;
    state: QuestionClosedState;
    reason?: 'away-off' | 'agent' | null;
  }): void;
  /** Follows `question.closed` until the returned function is called. */
  start(): () => void;
}
