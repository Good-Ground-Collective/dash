import type { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type {
  AgentNeedsYouItem,
  NeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import { endingStatuses } from '#src/agents/definitions/agent-ending-status/agent-ending-status.ts';
import type { AgentNeedsYouKind } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import { InMemoryItemSessions } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-sessions.ts';

/** How an agent item is opened in memory, as the Drizzle repository inserts it. */
export class InMemoryItemOpening {
  /** The new item, or `null` when its subagent's session has ended or its session or subagent already holds an open one. */
  static itemFor(props: {
    items: readonly NeedsYouItem[];
    records: InMemoryAgentRecords | undefined;
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    question: AgentHeartbeatQuestion | null;
    kind: AgentNeedsYouKind;
  }): AgentNeedsYouItem | null {
    const { items, records, reportedBy, sessionId, agentId } = props;
    const parentStatus =
      agentId === null ? null : (records?.parentStatus(props) ?? null);
    if (parentStatus !== null && endingStatuses.includes(parentStatus)) {
      return null;
    }

    const alreadyOpen = items.some(
      (item) =>
        (item.kind === 'needs_input' || item.kind === 'stopped_responding') &&
        item.resolvedAt === null &&
        item.reportedBy === reportedBy &&
        item.sessionId === sessionId &&
        item.agentId === agentId,
    );
    if (alreadyOpen) {
      return null;
    }

    return {
      id: crypto.randomUUID(),
      reportedBy,
      sessionId,
      agentId,
      question: props.question,
      kind: props.kind,
      where: InMemoryItemSessions.whereOf(props),
      sessionSummary: InMemoryItemSessions.summaryOf(props),
      openedAt: new Date().toISOString(),
      resolvedAt: null,
    };
  }
}
