import { and, desc, eq } from 'drizzle-orm';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import { agentQuestionSessionListLimit } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { AgentQuestionRows } from '#src/questions/repositories/agent-questions/agent-question-rows.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

/**
 * Looking up one question by its id, and the questions of one session.
 */
export class AgentQuestionLookup {
  static async byId(
    executor: DatabaseExecutor,
    id: string,
  ): Promise<AgentQuestionRecord | null> {
    const [row] = await executor
      .select()
      .from(agentQuestionTable)
      .where(eq(agentQuestionTable.id, id));
    return row === undefined ? null : AgentQuestionRows.record(row);
  }

  /** As `byId`, for a question of `workspaceId`, which it belongs to through the account that asked it. */
  static async inWorkspace(props: {
    executor: DatabaseExecutor;
    id: string;
    workspaceId: string;
  }): Promise<AgentQuestionRecord | null> {
    const [row] = await props.executor
      .select({ question: agentQuestionTable })
      .from(agentQuestionTable)
      .innerJoin(
        serviceProfileTable,
        eq(serviceProfileTable.principalId, agentQuestionTable.reportedBy),
      )
      .where(
        and(
          eq(agentQuestionTable.id, props.id),
          eq(serviceProfileTable.workspaceId, props.workspaceId),
        ),
      );
    return row === undefined ? null : AgentQuestionRows.record(row.question);
  }

  static async ofSession(props: {
    executor: DatabaseExecutor;
    principalId: string;
    sessionId: string;
  }): Promise<AgentQuestionRecord[]> {
    const newest = await props.executor
      .select()
      .from(agentQuestionTable)
      .where(
        and(
          eq(agentQuestionTable.reportedBy, props.principalId),
          eq(agentQuestionTable.sessionId, props.sessionId),
        ),
      )
      .orderBy(desc(agentQuestionTable.openedAt), desc(agentQuestionTable.id))
      .limit(agentQuestionSessionListLimit);
    return newest.toReversed().map((row) => AgentQuestionRows.record(row));
  }
}
