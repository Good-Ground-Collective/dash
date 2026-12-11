import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import type {
  QuestionAnswerEntry,
  QuestionDecision,
} from '#lib/questions/answering/question-answer-contracts.ts';

/** A feed that records what it was asked to send, and fails or holds the send on request. */
export class RecordingFeed {
  readonly sent: {
    question: OpenQuestion;
    answers: readonly QuestionAnswerEntry[];
    decision?: QuestionDecision | undefined;
  }[] = [];
  failure: Error | null = null;
  release: (() => void) | null = null;

  answer = async (props: {
    question: OpenQuestion;
    answers: readonly QuestionAnswerEntry[];
    decision?: QuestionDecision | undefined;
  }): Promise<void> => {
    this.sent.push(props);
    if (this.release === null) {
      if (this.failure !== null) throw this.failure;
      return;
    }
    await new Promise<void>((resolve) => {
      this.release = resolve;
    });
  };
}
