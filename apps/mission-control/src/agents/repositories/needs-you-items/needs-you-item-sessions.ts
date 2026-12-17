import { and, eq, or } from 'drizzle-orm';

import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { AgentNeedsYouKind } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import { endingStatuses } from '#src/agents/definitions/agent-ending-status/agent-ending-status.ts';
import {
  agentSessionTable,
  parentAgentId,
} from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import {
  needsYouItemTable,
  openAgentItem,
} from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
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

  /** Opens an item of `kind` for the session or subagent unless it already has an open one, and answers it, or `null` when it had one. A subagent's item is not opened once its session's own row has ended. */
  static async openItem(props: {
    executor: DatabaseExecutor;
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    question: AgentHeartbeatQuestion | null;
    kind: AgentNeedsYouKind;
  }): Promise<AgentNeedsYouItem | null> {
    const { executor } = props;
    if (
      props.agentId !== null &&
      (await NeedsYouItemSessions.parentEnded({
        executor,
        reportedBy: props.reportedBy,
        sessionId: props.sessionId,
      }))
    ) {
      return null;
    }

    const [row] = await executor
      .insert(needsYouItemTable)
      .values({
        reportedBy: props.reportedBy,
        sessionId: props.sessionId,
        agentId: NeedsYouItemRows.agentId(props.agentId),
        question: props.question,
        kind: props.kind,
      })
      .onConflictDoNothing({
        target: [
          needsYouItemTable.reportedBy,
          needsYouItemTable.sessionId,
          needsYouItemTable.agentId,
        ],
        where: openAgentItem,
      })
      .returning();
    if (row === undefined) return null;

    const [item] = await NeedsYouItemSessions.itemsOf({
      executor,
      rows: [row],
    });
    return item ?? null;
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
