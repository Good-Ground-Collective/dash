import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';

/** Whether recording a question stored it, found it already stored for the same principal, or found its id held by another principal's question. */
export type RecordQuestionResult =
  | { kind: 'recorded'; question: AgentQuestionRecord }
  | { kind: 'existing'; question: AgentQuestionRecord }
  | { kind: 'held_by_other_principal' };

/** What answering or closing a question did: the question after the change, nothing found, or the question as it stands because it was no longer open. */
export type QuestionTransitionResult =
  | { kind: 'changed'; question: AgentQuestionRecord }
  | { kind: 'not_found' }
  | { kind: 'not_open'; question: AgentQuestionRecord };

/** The questions handed over, and the ids ignored because they were not the principal's or were not waiting to be delivered. */
export interface MarkDeliveredResult {
  delivered: AgentQuestionRecord[];
  ignoredIds: string[];
}
