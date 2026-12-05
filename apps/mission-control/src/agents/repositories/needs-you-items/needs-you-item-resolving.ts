import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

import { agentNeedsYouKinds } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouResolvedReason } from '#src/agents/definitions/needs-you-resolved-reason/needs-you-resolved-reason.ts';
import { NeedsYouItemSessions } from '#src/agents/repositories/needs-you-items/needs-you-item-sessions.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Closing the open items of a session, a subagent or one item. */
export class NeedsYouItemResolving {
  static oneOf(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
  }): ReturnType<typeof and> {
    return and(
      eq(needsYouItemTable.reportedBy, props.reportedBy),
      eq(needsYouItemTable.sessionId, props.sessionId),
      eq(needsYouItemTable.agentId, NeedsYouItemRows.agentId(props.agentId)),
    );
  }

  static sessionOf(props: {
    reportedBy: string;
    sessionId: string;
  }): ReturnType<typeof and> {
    return and(
      eq(needsYouItemTable.reportedBy, props.reportedBy),
      eq(needsYouItemTable.sessionId, props.sessionId),
    );
  }

  static stoppedOf(props: {
    reportedBy: string;
    sessionId: string;
  }): ReturnType<typeof and> {
    return and(
      NeedsYouItemResolving.sessionOf(props),
      eq(needsYouItemTable.kind, 'stopped_responding'),
    );
  }

  static agentItem(props: { id: string }): ReturnType<typeof and> {
    return and(
      eq(needsYouItemTable.id, props.id),
      inArray(needsYouItemTable.kind, agentNeedsYouKinds),
    );
  }

  /** Resolves each still-open item `scope` matches for `reason`, and answers them. */
  static async open(props: {
    executor: DatabaseExecutor;
    scope: ReturnType<typeof and>;
    reason: NeedsYouResolvedReason;
  }): Promise<AgentNeedsYouItem[]> {
    const rows = await props.executor
      .update(needsYouItemTable)
      .set({ resolvedAt: sql`now()`, resolvedReason: props.reason })
      .where(and(props.scope, isNull(needsYouItemTable.resolvedAt)))
      .returning();
    return NeedsYouItemSessions.itemsOf({ executor: props.executor, rows });
  }
}
