import { and, asc, eq, inArray } from 'drizzle-orm';

import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type { MarkDeliveredResult } from '#src/questions/contracts/agent-question-results.ts';
import { agentQuestionClaimLimit } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { AgentQuestionRows } from '#src/questions/repositories/agent-questions/agent-question-rows.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

/** Handing a principal the answers given in Dash, on the executor its caller chose. */
export class AgentQuestionDelivery {
  static async claim(props: {
    executor: DatabaseExecutor;
    principalId: string;
  }): Promise<AgentQuestionRecord[]> {
    const rows = await props.executor
      .select()
      .from(agentQuestionTable)
      .where(AgentQuestionDelivery.answeredInDash(props.principalId))
      .orderBy(asc(agentQuestionTable.answeredAt), asc(agentQuestionTable.id))
      .limit(agentQuestionClaimLimit);
    return rows.map((row) => AgentQuestionRows.record(row));
  }

  static async markDelivered(props: {
    executor: DatabaseExecutor;
    principalId: string;
    ids: readonly string[];
  }): Promise<MarkDeliveredResult> {
    const now = new Date();
    const rows = await props.executor
      .update(agentQuestionTable)
      .set({ status: 'delivered', deliveredAt: now, closedAt: now })
      .where(
        and(
          inArray(agentQuestionTable.id, [...props.ids]),
          AgentQuestionDelivery.answeredInDash(props.principalId),
        ),
      )
      .returning();

    const deliveredIds = new Set(rows.map((row) => row.id));
    return {
      delivered: rows.map((row) => AgentQuestionRows.record(row)),
      ignoredIds: props.ids.filter((id) => !deliveredIds.has(id)),
    };
  }

  private static answeredInDash(principalId: string) {
    return and(
      eq(agentQuestionTable.reportedBy, principalId),
      eq(agentQuestionTable.status, 'answered'),
      eq(agentQuestionTable.answeredIn, 'dash'),
    );
  }
}
