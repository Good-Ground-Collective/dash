import type { DismissedRequestScope } from '#src/agents/repositories/needs-you-item-dismissals/needs-you-item-dismissals.ts';
import { InMemoryItemDismissals } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-dismissals.ts';
import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type {
  AgentNeedsYouItem,
  MajorBreakNeedsYouItem,
  NeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouResolvedReason } from '#src/agents/definitions/needs-you-resolved-reason/needs-you-resolved-reason.ts';
import type {
  AgentQuestionRecord,
  RetiredItemCounts,
} from '#src/agents/repositories/needs-you-items/needs-you-item-diagnostics.ts';
import type { AgentNeedsYouKind } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import { endingStatuses } from '#src/agents/definitions/agent-ending-status/agent-ending-status.ts';
import { InMemoryItemSessions } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-sessions.ts';
import type {
  InMemoryAgentRecords,
  InMemoryRollbackParticipant,
} from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryMentionItems } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-mention-items.ts';
import { InMemoryMajorBreaks } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-major-breaks.ts';
import type {
  MajorBreakRead,
  MajorBreakReplacement,
} from '#src/agents/repositories/needs-you-items/needs-you-item-major-breaks.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import {
  InMemoryItemAsks,
  type ItemAskLookup,
} from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-asks.ts';

/** The most open items of one group a person is answered. */
const openItemLimit = 100;

/** Needs you items in memory, holding at most one open item per session or subagent as the Drizzle repository does. */
export class InMemoryNeedsYouItems
  implements NeedsYouItemRepository, InMemoryRollbackParticipant
{
  readonly items: NeedsYouItem[] = [];
  readonly mentions = new InMemoryMentionItems({ items: this.items });
  /** Why each resolved agent item closed, by item id. */
  readonly resolvedReasons = new Map<string, NeedsYouResolvedReason>();
  private readonly dismissals = new InMemoryItemDismissals();
  private readonly breakSources = new Map<
    string,
    { userId: string; connectionId: string }
  >();
  private readonly breakLastRuns = new Map<string, Date>();
  private readonly records: InMemoryAgentRecords | undefined;
  private readonly asks: ItemAskLookup | undefined;

  /** `records` is where a subagent's session is looked up, to refuse an item once that session has ended. `asks` is where the questions an item asks are looked up, as the Drizzle listing joins them from stored questions. */
  constructor(
    props: { records?: InMemoryAgentRecords; asks?: ItemAskLookup } = {},
  ) {
    this.records = props.records;
    this.asks = props.asks;
    props.records?.enlist(this);
  }

  snapshot(): () => void {
    const before = [...this.items];
    return () => this.items.splice(0, this.items.length, ...before);
  }

  /** Rows are not locked in memory; answers whether the session's own row, or the named subagent's, has ended. */
  async lockParent(props: {
    reportedBy: string;
    sessionId: string;
    agentId?: string | null | undefined;
  }): Promise<boolean> {
    const { agentId } = props;
    const statuses = [
      this.records?.parentStatus(props) ?? null,
      agentId === undefined || agentId === null
        ? null
        : (this.records?.subagentStatus({ ...props, agentId }) ?? null),
    ];
    return statuses.some(
      (status) => status !== null && endingStatuses.includes(status),
    );
  }

  async open(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    question: AgentHeartbeatQuestion | null;
    kind: AgentNeedsYouKind;
  }): Promise<AgentNeedsYouItem | null> {
    const parentStatus =
      props.agentId === null
        ? null
        : (this.records?.parentStatus(props) ?? null);
    if (parentStatus !== null && endingStatuses.includes(parentStatus)) {
      return null;
    }

    const alreadyOpen = this.items.some(
      (item) =>
        InMemoryNeedsYouItems.isAgentItem(item) &&
        item.resolvedAt === null &&
        item.reportedBy === props.reportedBy &&
        item.sessionId === props.sessionId &&
        item.agentId === props.agentId,
    );
    if (alreadyOpen) {
      return null;
    }

    const item: AgentNeedsYouItem = {
      id: crypto.randomUUID(),
      reportedBy: props.reportedBy,
      sessionId: props.sessionId,
      agentId: props.agentId,
      question: props.question,
      kind: props.kind,
      where: InMemoryItemSessions.whereOf({ records: this.records, ...props }),
      sessionSummary: InMemoryItemSessions.summaryOf({
        records: this.records,
        ...props,
      }),
      openedAt: new Date().toISOString(),
      resolvedAt: null,
    };
    this.items.push(item);
    return this.withCurrentWhere(item);
  }

  async replaceMajorBreaks(
    props: MajorBreakRead,
  ): Promise<MajorBreakReplacement> {
    return InMemoryMajorBreaks.replace({
      items: this.items,
      sources: this.breakSources,
      lastRuns: this.breakLastRuns,
      ...props,
    });
  }

  async resolveOne(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    reason: NeedsYouResolvedReason;
    sparing?: readonly string[] | undefined;
  }): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      (item) =>
        item.reportedBy === props.reportedBy &&
        item.sessionId === props.sessionId &&
        item.agentId === props.agentId &&
        !(props.sparing ?? []).includes(item.id),
      props.reason,
    );
  }

  async resolveSession(props: {
    reportedBy: string;
    sessionId: string;
    reason: NeedsYouResolvedReason;
    sparing?: readonly string[] | undefined;
  }): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      (item) =>
        item.reportedBy === props.reportedBy &&
        item.sessionId === props.sessionId &&
        !(props.sparing ?? []).includes(item.id),
      props.reason,
    );
  }

  async resolveStopped(props: {
    reportedBy: string;
    sessionId: string;
    reason: NeedsYouResolvedReason;
  }): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      (item) =>
        item.reportedBy === props.reportedBy &&
        item.sessionId === props.sessionId &&
        item.kind === 'stopped_responding',
      props.reason,
    );
  }

  async findAgentItem(props: { id: string }) {
    const found = this.items.find((item) => item.id === props.id);
    return found !== undefined && InMemoryNeedsYouItems.isAgentItem(found)
      ? this.withCurrentWhere(found)
      : null;
  }

  async resolveItem(props: {
    id: string;
    reason: NeedsYouResolvedReason;
  }): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere((item) => item.id === props.id, props.reason);
  }

  async dismissStopped(props: { id: string }): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      (item) => item.id === props.id && item.kind === 'stopped_responding',
      'dismissed',
    );
  }

  async dismissFor(props: { id: string; userId: string }): Promise<boolean> {
    return this.dismissals.add(props);
  }

  async resolveDismissed(
    props: DismissedRequestScope,
  ): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      (item) => this.dismissals.supersedes(props, item),
      'answered',
    );
  }

  async openMajorBreaks(props: {
    userId: string;
    connectionId: string;
  }): Promise<MajorBreakNeedsYouItem[]> {
    return InMemoryMajorBreaks.openFor({
      items: this.items,
      sources: this.breakSources,
      ...props,
    });
  }

  async agentQuestionsSince(
    props: Parameters<NeedsYouItemRepository['agentQuestionsSince']>[0],
  ): Promise<AgentQuestionRecord[]> {
    return this.items
      .flatMap((item) => (item.kind === 'needs_input' ? [item] : []))
      .filter(
        (item) =>
          item.resolvedAt === null ||
          new Date(item.openedAt).getTime() >= props.since.getTime(),
      )
      .toSorted((a, b) => b.openedAt.localeCompare(a.openedAt))
      .map((item) => ({
        item: this.withCurrentWhere(item),
        resolvedReason: this.resolvedReasons.get(item.id) ?? null,
      }));
  }

  async retiredSince(
    props: Parameters<NeedsYouItemRepository['retiredSince']>[0],
  ): Promise<RetiredItemCounts> {
    const lostAgents = this.items.filter(
      (item) =>
        item.kind === 'stopped_responding' &&
        new Date(item.openedAt).getTime() >= props.since.getTime(),
    );
    return { lostAgents: lostAgents.length, jiraDue: 0 };
  }

  /** The 100 newest open items that are not lost agents plus the 100 newest lost agents, newest first together, as the Drizzle listing limits them. */
  async listOpen(props: { userId: string }): Promise<NeedsYouItem[]> {
    const asked = await this.dismissals.stillAsked({
      userId: props.userId,
      items: this.items,
      asks: this.asks,
    });
    const visible = this.items
      .filter(
        (item) =>
          item.resolvedAt === null &&
          (!this.dismissals.has({ id: item.id, userId: props.userId }) ||
            asked.has(item.id)) &&
          (InMemoryNeedsYouItems.isAgentItem(item) ||
            this.breakSources.get(item.id)?.userId === props.userId ||
            this.mentions.isFor({ id: item.id, userId: props.userId })),
      )
      .toSorted((a, b) => b.openedAt.localeCompare(a.openedAt));
    const lost = visible.filter((item) => item.kind === 'stopped_responding');
    const attention = visible.filter(
      (item) => item.kind !== 'stopped_responding',
    );
    const shown = [
      ...attention.slice(0, openItemLimit),
      ...lost.slice(0, openItemLimit),
    ].toSorted((a, b) => b.openedAt.localeCompare(a.openedAt));
    return Promise.all(
      shown.map(async (item) =>
        InMemoryNeedsYouItems.isAgentItem(item)
          ? InMemoryItemAsks.attach(this.asks, this.withCurrentWhere(item))
          : item,
      ),
    );
  }

  /** The item with where its session runs now, as the Drizzle repository reads it when answering, not as it was when the item opened. */
  private withCurrentWhere(item: AgentNeedsYouItem): AgentNeedsYouItem {
    return {
      ...item,
      where: InMemoryItemSessions.whereOf({ records: this.records, ...item }),
      sessionSummary: InMemoryItemSessions.summaryOf({
        records: this.records,
        ...item,
      }),
    };
  }

  private resolveWhere(
    matches: (item: AgentNeedsYouItem) => boolean,
    reason: NeedsYouResolvedReason,
  ): AgentNeedsYouItem[] {
    const resolved: AgentNeedsYouItem[] = [];
    for (const [index, item] of this.items.entries()) {
      if (
        InMemoryNeedsYouItems.isAgentItem(item) &&
        item.resolvedAt === null &&
        matches(item)
      ) {
        const closed = { ...item, resolvedAt: new Date().toISOString() };
        this.items[index] = closed;
        this.resolvedReasons.set(closed.id, reason);
        resolved.push(this.withCurrentWhere(closed));
      }
    }
    return resolved;
  }

  private static isAgentItem(item: NeedsYouItem): item is AgentNeedsYouItem {
    return item.kind === 'needs_input' || item.kind === 'stopped_responding';
  }
}
