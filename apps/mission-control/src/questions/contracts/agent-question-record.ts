import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';

import type { AgentQuestionAnsweredIn } from '#src/questions/definitions/agent-question-answered-in/agent-question-answered-in.ts';
import type {
  AgentQuestionOutcome,
  AgentQuestionStatus,
} from '#src/questions/definitions/agent-question-status/agent-question-status.ts';

/** The `agent.answer` message as stored: the one Dash produced for an answer in Dash, or the agent's own for a question it withdrew or that was answered in the terminal. `reason` is only on a withdrawal. */
export interface AgentAnswerMessage {
  schemaVersion: string;
  kind: 'agent.answer';
  id: string;
  emittedAt: string;
  payload: {
    questionId: string;
    sessionId: string;
    outcome: AgentQuestionOutcome;
    answeredIn: AgentQuestionAnsweredIn;
    answers: { question: string; selected: string[]; other?: string }[];
    reason?: 'away-off' | 'agent';
  };
}

/** An agent's question as Mission Control keeps it. */
export interface AgentQuestionRecord {
  id: string;
  principalId: string;
  sessionId: string;
  agentId: string | null;
  needsYouItemId: string | null;
  message: AgentQuestion;
  status: AgentQuestionStatus;
  answer: AgentAnswerMessage | null;
  answeredIn: AgentQuestionAnsweredIn | null;
  answeredByUserId: string | null;
  openedAt: Date;
  answeredAt: Date | null;
  deliveredAt: Date | null;
  closedAt: Date | null;
}
