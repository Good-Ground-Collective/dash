import { eq } from 'drizzle-orm';

import type { RetiredItemCounts } from '#src/agents/repositories/needs-you-items/needs-you-item-diagnostics.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

/** A workspace's closed items of the kinds Needs you no longer raises. */
export class RetiredWorkspaceItems {
  /** Stores `counts` of them in the workspace, the Jira ones read through the connection of its major break. */
  static async seed(props: {
    database: PostgresDatabase;
    workspaceId: string;
    ownerUserId: string;
    reportedBy: string;
    majorBreakId: string;
    counts: RetiredItemCounts;
  }): Promise<void> {
    const { database, workspaceId, ownerUserId, reportedBy, counts } = props;
    const [majorBreak] = await database.system
      .select({ connectionId: needsYouItemTable.connectionId })
      .from(needsYouItemTable)
      .where(eq(needsYouItemTable.id, props.majorBreakId));
    const resolvedAt = new Date();

    await database.system.insert(needsYouItemTable).values([
      ...Array.from({ length: counts.lostAgents }, (_, index) => ({
        workspaceId,
        kind: 'stopped_responding' as const,
        reportedBy,
        sessionId: `lost-${String(index)}`,
        resolvedAt,
      })),
      ...Array.from({ length: counts.jiraDue }, (_, index) => ({
        workspaceId,
        kind: 'jira_due_issue' as const,
        ownerUserId,
        connectionId: majorBreak?.connectionId,
        issueKey: `DL-${String(index)}`,
        issueSummary: 'Fix it',
        issueUrl: 'https://example.com',
        issueDueDate: '2026-12-02',
        resolvedAt,
      })),
    ]);
  }
}
