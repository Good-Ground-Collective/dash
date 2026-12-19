import { agentAnswerReasons } from '@good-ground-collective/agentic-communication-standards';

import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';

/** What a withdrawn question was withdrawn by. */
export class AgentQuestionWithdrawal {
  /** True when the question's agent withdrew it with reason `agent` or `away-off`. These are the only withdrawals a terminal answer can still turn into an answer. A question Dash withdrew when its artifacts were refused has no answer to say so. */
  static byAgent(
    question: Pick<AgentQuestionRecord, 'status' | 'answeredIn' | 'answer'>,
  ): boolean {
    const reason = question.answer?.payload.reason;

    return (
      question.status === 'withdrawn' &&
      question.answeredIn === 'terminal' &&
      reason !== undefined &&
      agentAnswerReasons.includes(reason)
    );
  }
}
