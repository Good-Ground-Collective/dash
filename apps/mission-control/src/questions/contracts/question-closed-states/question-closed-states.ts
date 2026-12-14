import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { QuestionClosedState } from '#src/questions/contracts/question-closed-state.ts';
import { agentQuestionStatusSchema } from '#src/questions/definitions/agent-question-status/agent-question-status.ts';

const closedStatusSchema = agentQuestionStatusSchema.exclude(['open']);

const closedOutcomes = {
  answered: 'answered',
  delivered: 'answered',
  withdrawn: 'withdrawn',
  cancelled: 'cancelled',
} as const;

/** Derives how a closed question ended, in one place for the 409 and the read. */
export class QuestionClosedStates {
  /** How a question that is no longer open ended, with its winning answers when it has them. Throws for a question that is still open. */
  static of(question: AgentQuestionRecord): QuestionClosedState {
    const closed: QuestionClosedState = {
      outcome: closedOutcomes[closedStatusSchema.parse(question.status)],
      answeredIn: question.answeredIn,
    };
    if (question.answer !== null) {
      closed.answers = question.answer.payload.answers;
    }
    return closed;
  }
}
