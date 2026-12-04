import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

type AgentQuestionRow = typeof agentQuestionTable.$inferSelect;

/** A question as the table holds it. */
export class AgentQuestionRows {
  static record(row: AgentQuestionRow): AgentQuestionRecord {
    return {
      id: row.id,
      principalId: row.reportedBy,
      sessionId: row.sessionId,
      agentId: row.agentId,
      needsYouItemId: row.needsYouItemId,
      message: row.message,
      status: row.status,
      answer: row.answer,
      answeredIn: row.answeredIn,
      answeredByUserId: row.answeredByUserId,
      openedAt: row.openedAt,
      answeredAt: row.answeredAt,
      deliveredAt: row.deliveredAt,
      closedAt: row.closedAt,
    };
  }
}
