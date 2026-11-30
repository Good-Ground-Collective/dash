import { and, eq, or } from 'drizzle-orm';

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { agentSessionTable } from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import type { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** The session each agent item is about, which says where the agent runs. */
export class NeedsYouItemSessions {
  /** The agent rows as items, each with where its session runs, read from the session's own row or else a subagent's. */
  static async itemsOf(props: {
    executor: DatabaseExecutor;
    rows: (typeof needsYouItemTable.$inferSelect)[];
  }): Promise<AgentNeedsYouItem[]> {
    if (props.rows.length === 0) return [];

    const sessions = await props.executor
      .select()
      .from(agentSessionTable)
      .where(
        or(
          ...props.rows.map((row) =>
            and(
              eq(
                agentSessionTable.reportedBy,
                NeedsYouItemRows.reportedBy(row),
              ),
              eq(agentSessionTable.sessionId, NeedsYouItemRows.sessionId(row)),
            ),
          ),
        ),
      );

    return props.rows.map((row) =>
      NeedsYouItemRows.agentItem(
        row,
        sessions.filter(
          (session) =>
            session.reportedBy === row.reportedBy &&
            session.sessionId === row.sessionId,
        ),
      ),
    );
  }
}
