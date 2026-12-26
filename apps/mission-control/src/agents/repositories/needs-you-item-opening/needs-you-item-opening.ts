import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { AgentNeedsYouKind } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import { NeedsYouItemSessions } from '#src/agents/repositories/needs-you-items/needs-you-item-sessions.ts';
import {
  needsYouItemTable,
  openAgentItem,
} from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';

/** Opening an item for an agent session or subagent. */
export class NeedsYouItemOpening {
  /** Opens an item of `kind` for the session or subagent unless it already has an open one, and answers it, or `null` when it had one. A subagent's item is not opened once its session's own row has ended. */
  static async open(props: {
    executor: DatabaseExecutor;
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    question: AgentHeartbeatQuestion | null;
    kind: AgentNeedsYouKind;
    workspaceId: string;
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
        workspaceId: props.workspaceId,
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
}
