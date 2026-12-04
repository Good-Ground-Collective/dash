import type {
  AgentAnswer,
  AgentQuestion,
} from '@good-ground-collective/agentic-communication-standards';

import type { AgentQuestionAnsweredIn } from '#src/questions/definitions/agent-question-answered-in/agent-question-answered-in.ts';
import type { AgentQuestionStatus } from '#src/questions/definitions/agent-question-status/agent-question-status.ts';

/** An agent's question as Mission Control keeps it. */
export interface AgentQuestionRecord {
  id: string;
  principalId: string;
  sessionId: string;
  agentId: string | null;
  needsYouItemId: string | null;
  message: AgentQuestion;
  status: AgentQuestionStatus;
  answer: AgentAnswer | null;
  answeredIn: AgentQuestionAnsweredIn | null;
  answeredByUserId: string | null;
  openedAt: Date;
  answeredAt: Date | null;
  deliveredAt: Date | null;
  closedAt: Date | null;
}
