import { and, eq, inArray, or } from 'drizzle-orm';

import { agentNeedsYouKinds } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { endingStatuses } from '#src/agents/definitions/agent-ending-status/agent-ending-status.ts';
import {
  agentSessionTable,
  parentAgentId,
} from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** The session each agent item is about, which says where the agent runs. */
export class NeedsYouItemSessions {
  /** The agent item with this id, open or resolved, or `null` when there is none or it is not an agent item. */
  static async agentItemById(props: {
    executor: DatabaseExecutor;
    id: string;
  }): Promise<AgentNeedsYouItem | null> {
    const rows = await props.executor
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          eq(needsYouItemTable.id, props.id),
          inArray(needsYouItemTable.kind, agentNeedsYouKinds),
        ),
      );
    const [item] = await NeedsYouItemSessions.itemsOf({
      executor: props.executor,
      rows,
    });
    return item ?? null;
  }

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

  /** Reads the session's own row `FOR SHARE`, so its ending heartbeat's upsert waits for the caller's transaction. Answers whether that row has ended. */
  static async parentEnded(props: {
    executor: DatabaseExecutor;
    reportedBy: string;
    sessionId: string;
  }): Promise<boolean> {
    return NeedsYouItemSessions.rowEnded({ ...props, agentId: parentAgentId });
  }

  /** Locks the session's own row `FOR SHARE`, then the subagent's own row when `agentId` names one. Answers whether either has ended. */
  static async lockedEnded(props: {
    executor: DatabaseExecutor;
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
  }): Promise<boolean> {
    const { agentId, ...session } = props;
    const parentEnded = await NeedsYouItemSessions.parentEnded(session);
    if (agentId === null) return parentEnded;

    const subagentEnded = await NeedsYouItemSessions.subagentEnded({
      ...session,
      agentId,
    });
    return parentEnded || subagentEnded;
  }

  /** Reads one subagent's own row `FOR SHARE`, so its ending heartbeat's upsert waits for the caller's transaction. Answers whether that row has ended, `false` when it has none. Take it after `parentEnded`. */
  static async subagentEnded(props: {
    executor: DatabaseExecutor;
    reportedBy: string;
    sessionId: string;
    agentId: string;
  }): Promise<boolean> {
    return NeedsYouItemSessions.rowEnded(props);
  }

  private static async rowEnded(props: {
    executor: DatabaseExecutor;
    reportedBy: string;
    sessionId: string;
    agentId: string;
  }): Promise<boolean> {
    const [row] = await props.executor
      .select({ status: agentSessionTable.status })
      .from(agentSessionTable)
      .where(
        and(
          eq(agentSessionTable.reportedBy, props.reportedBy),
          eq(agentSessionTable.sessionId, props.sessionId),
          eq(agentSessionTable.agentId, props.agentId),
        ),
      )
      .for('share');
    return row !== undefined && endingStatuses.includes(row.status);
  }
}
