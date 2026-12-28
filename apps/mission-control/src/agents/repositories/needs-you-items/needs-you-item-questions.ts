import { and, eq, isNull } from 'drizzle-orm';

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemResolving } from '#src/agents/repositories/needs-you-items/needs-you-item-resolving.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import { NeedsYouItemSessions } from '#src/agents/repositories/needs-you-items/needs-you-item-sessions.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

export interface NeedsYouItemQuestions {
  /**
   * The open `needs_input` item of the session or subagent, or `null` when it has none, locking
   * that row `FOR UPDATE` until `transaction` ends so a resolution of it waits, and a resolution
   * that came first is seen. Call it after `lockParent`. A session is its `(reportedBy,
   * sessionId)`. Runs on `transaction`.
   */
  findOpen(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    transaction: DatabaseExecutor;
  }): Promise<AgentNeedsYouItem | null>;
  /**
   * Every open `needs_input` item of the session, subagents' included, locked `FOR UPDATE` until
   * `transaction` ends, as `findOpen` locks one. Call it after `lockParent`. Runs on `transaction`.
   */
  lockOpenOfSession(props: {
    reportedBy: string;
    sessionId: string;
    transaction: DatabaseExecutor;
  }): Promise<AgentNeedsYouItem[]>;
  /** The agent item with this id as it is now, resolved or not, locked `FOR UPDATE` until `transaction` ends, or `null` when there is none. Call it after `lockParent`, so the session row lock always comes first. */
  lockItem(props: {
    id: string;
    transaction: DatabaseExecutor;
  }): Promise<AgentNeedsYouItem | null>;
}

export class DrizzleNeedsYouItemQuestions implements NeedsYouItemQuestions {
  async findOpen(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    transaction: DatabaseExecutor;
  }): Promise<AgentNeedsYouItem | null> {
    const executor = props.transaction;
    const rows = await executor
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          eq(needsYouItemTable.reportedBy, props.reportedBy),
          eq(needsYouItemTable.sessionId, props.sessionId),
          eq(
            needsYouItemTable.agentId,
            NeedsYouItemRows.agentId(props.agentId),
          ),
          eq(needsYouItemTable.kind, 'needs_input'),
          isNull(needsYouItemTable.resolvedAt),
        ),
      )
      .for('update');
    const [item] = await NeedsYouItemSessions.itemsOf({ executor, rows });
    return item ?? null;
  }

  async lockOpenOfSession(props: {
    reportedBy: string;
    sessionId: string;
    transaction: DatabaseExecutor;
  }): Promise<AgentNeedsYouItem[]> {
    const executor = props.transaction;
    const rows = await executor
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          eq(needsYouItemTable.reportedBy, props.reportedBy),
          eq(needsYouItemTable.sessionId, props.sessionId),
          eq(needsYouItemTable.kind, 'needs_input'),
          isNull(needsYouItemTable.resolvedAt),
        ),
      )
      .orderBy(needsYouItemTable.id)
      .for('update');
    return NeedsYouItemSessions.itemsOf({ executor, rows });
  }

  async lockItem(props: {
    id: string;
    transaction: DatabaseExecutor;
  }): Promise<AgentNeedsYouItem | null> {
    const executor = props.transaction;
    const rows = await executor
      .select()
      .from(needsYouItemTable)
      .where(NeedsYouItemResolving.agentItem(props))
      .for('update');
    const [item] = await NeedsYouItemSessions.itemsOf({
      executor,
      rows,
    });
    return item ?? null;
  }
}
