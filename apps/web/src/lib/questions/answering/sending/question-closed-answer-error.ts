import type { QuestionClosedState } from '#lib/questions/answering/question-answer-contracts.ts';

/** Mission Control refused an answer with 409 because the question was no longer open. `closed` is how it ended. */
export class QuestionClosedAnswerError extends Error {
  override name = 'QuestionClosedAnswerError';
  readonly closed: QuestionClosedState;

  constructor(props: { closed: QuestionClosedState }) {
    super('The question was no longer open to an answer.');
    this.closed = props.closed;
  }
}
