import type { QuestionClosedState } from '#lib/questions/answering/question-answer-contracts.ts';
import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';

/** Closings that remember what was sent from here and what was recorded closed. */
export class RecordingClosings implements QuestionClosings {
  readonly sent = new Set<string>();
  readonly closed: string[] = [];
  readonly closedStates: QuestionClosedState[] = [];
  closing = (): null => null;
  sentFromHere = (questionId: string): boolean => this.sent.has(questionId);
  markSent = (questionId: string): void => void this.sent.add(questionId);
  unmarkSent = (questionId: string): void => void this.sent.delete(questionId);
  recordClosed = (props: {
    questionId: string;
    state: QuestionClosedState;
  }): void => {
    this.closed.push(props.questionId);
    this.closedStates.push(props.state);
  };
  start = (): (() => void) => () => {};
}
