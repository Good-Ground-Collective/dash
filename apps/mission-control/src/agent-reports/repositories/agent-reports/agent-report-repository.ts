import { agentReportsPerSessionMax } from '@good-ground-collective/agentic-communication-standards';
import { and, count, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  AgentReportDraft,
  AgentReportStoreResult,
} from '#src/agent-reports/contracts/agent-report.ts';
import { agentReportTable } from '#src/agent-reports/repositories/agent-reports/agent-reports-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';

const drizzleAgentReportRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface AgentReportRepository {
  /**
   * Stores the report under its workspace. A report whose id the workspace already has is a
   * `duplicate`, even from a session at its limit, and one another workspace stored is
   * `id-in-use`. A session that has filed `agentReportsPerSessionMax` reports with this key is
   * refused as `report-limit`, however many arrive at once. The report links the claimed task
   * only when that task is the workspace's and ran on the sender's bench. Nothing is stored
   * unless the answer is `created`.
   */
  store(draft: AgentReportDraft): Promise<AgentReportStoreResult>;
}

export class DrizzleAgentReportRepository implements AgentReportRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleAgentReportRepositoryPropsSchema>) {
    this.database =
      drizzleAgentReportRepositoryPropsSchema.parse(props).database;
  }

  async store(draft: AgentReportDraft): Promise<AgentReportStoreResult> {
    return this.database.inWorkspace(
      draft.workspaceId,
      async (transaction): Promise<AgentReportStoreResult> => {
        await transaction.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${JSON.stringify(['agent-report', draft.workspaceId, draft.reportedBy, draft.sessionId])}, 0))`,
        );

        if (await DrizzleAgentReportRepository.isStored(transaction, draft)) {
          return { kind: 'duplicate' };
        }
        if (
          (await DrizzleAgentReportRepository.sessionCount(
            transaction,
            draft,
          )) >= agentReportsPerSessionMax
        ) {
          return { kind: 'report-limit' };
        }

        const { claimedTaskId: _claimed, ...report } = draft;
        const inserted = await transaction
          .insert(agentReportTable)
          .values({
            ...report,
            taskId: await DrizzleAgentReportRepository.ownTaskId(
              transaction,
              draft,
            ),
            receivedAt: new Date(),
          })
          .onConflictDoNothing({ target: agentReportTable.id })
          .returning({ id: agentReportTable.id });
        if (inserted.length > 0) {
          return { kind: 'created' };
        }

        return (await DrizzleAgentReportRepository.isStored(transaction, draft))
          ? { kind: 'duplicate' }
          : { kind: 'id-in-use' };
      },
    );
  }

  private static async isStored(
    transaction: DatabaseExecutor,
    draft: AgentReportDraft,
  ): Promise<boolean> {
    const rows = await transaction
      .select({ id: agentReportTable.id })
      .from(agentReportTable)
      .where(
        and(
          eq(agentReportTable.workspaceId, draft.workspaceId),
          eq(agentReportTable.id, draft.id),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  private static async sessionCount(
    transaction: DatabaseExecutor,
    draft: AgentReportDraft,
  ): Promise<number> {
    const [row] = await transaction
      .select({ filed: count() })
      .from(agentReportTable)
      .where(
        and(
          eq(agentReportTable.workspaceId, draft.workspaceId),
          eq(agentReportTable.reportedBy, draft.reportedBy),
          eq(agentReportTable.sessionId, draft.sessionId),
        ),
      );
    return row?.filed ?? 0;
  }

  private static async ownTaskId(
    transaction: DatabaseExecutor,
    draft: AgentReportDraft,
  ): Promise<string | null> {
    const claimed = z.uuid().safeParse(draft.claimedTaskId);
    if (!claimed.success) {
      return null;
    }
    const [task] = await transaction
      .select({ id: taskTable.id })
      .from(taskTable)
      .where(
        and(
          eq(taskTable.id, claimed.data),
          eq(taskTable.workspaceId, draft.workspaceId),
          eq(taskTable.serviceProfileId, draft.reportedBy),
        ),
      )
      .limit(1);
    return task?.id ?? null;
  }
}
