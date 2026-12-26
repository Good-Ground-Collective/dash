import type { z } from 'zod';

import type {
  DismissalOutcome,
  DismissedRequestScope,
} from '#src/agents/repositories/needs-you-item-dismissals/needs-you-item-dismissals.ts';
import { inMemoryNeedsYouItemsPropsSchema } from '#src/agents/__tests__/support/needs-you-items/in-memory-needs-you-items-props.ts';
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
import { InMemoryItemSessions } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-sessions.ts';
import type {
  InMemoryAgentRecords,
  InMemoryRollbackParticipant,
} from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import { InMemoryItemDiagnostics } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-diagnostics.ts';
import { InMemoryItemOpening } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-opening.ts';
import { InMemoryItemListing } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-item-listing.ts';
import { InMemoryArtifactCardItems } from '#src/agents/repositories/needs-you-items/__tests__/support/in-memory-artifact-card-items.ts';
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

/** Needs you items in memory, holding at most one open item per session or subagent as the Drizzle repository does. */
export class InMemoryNeedsYouItems
  implements NeedsYouItemRepository, InMemoryRollbackParticipant
{
  readonly items: NeedsYouItem[] = [];
  /** The workspace of each item, by item id, as the `needs_you_item.workspace_id` column holds it. */
  readonly workspaceIds = new Map<string, string>();
  readonly mentions = new InMemoryMentionItems({
    items: this.items,
    workspaceIds: this.workspaceIds,
  });
  readonly cards: InMemoryArtifactCardItems;
  /** Why each resolved agent item closed, by item id. */
  readonly resolvedReasons = new Map<string, NeedsYouResolvedReason>();
  readonly dismissals = new InMemoryItemDismissals();
  private readonly breakSources = new Map<
    string,
    { userId: string; connectionId: string }
  >();
  private readonly breakLastRuns = new Map<string, Date>();
  private readonly records: InMemoryAgentRecords | undefined;
  private readonly asks: ItemAskLookup | undefined;

  constructor(props?: z.input<typeof inMemoryNeedsYouItemsPropsSchema>) {
    const parsed = inMemoryNeedsYouItemsPropsSchema.parse(props);
    this.records = parsed.records;
    this.asks = parsed.asks;
    this.cards = new InMemoryArtifactCardItems({
      items: this.items,
      workspaceIds: this.workspaceIds,
      artifacts: parsed.artifacts,
    });
    parsed.records?.enlist(this);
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
    return InMemoryItemSessions.hasEnded({ records: this.records, ...props });
  }

  async open(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    question: AgentHeartbeatQuestion | null;
    kind: AgentNeedsYouKind;
    workspaceId: string;
  }): Promise<AgentNeedsYouItem | null> {
    const item = InMemoryItemOpening.itemFor({
      items: this.items,
      records: this.records,
      ...props,
    });
    if (item === null) {
      return null;
    }
    this.items.push(item);
    this.workspaceIds.set(item.id, props.workspaceId);
    return this.withCurrentWhere(item);
  }

  async replaceMajorBreaks(
    props: MajorBreakRead,
  ): Promise<MajorBreakReplacement> {
    return InMemoryMajorBreaks.replace({
      items: this.items,
      sources: this.breakSources,
      lastRuns: this.breakLastRuns,
      workspaceIds: this.workspaceIds,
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

  async findAgentItem(props: { id: string; workspaceId: string }) {
    return this.agentItemAmong(this.itemsIn(props.workspaceId), props.id);
  }

  async findAgentItemInAnyWorkspace(props: { id: string }) {
    return this.agentItemAmong(this.items, props.id);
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

  async dismissFor(props: {
    id: string;
    userId: string;
  }): Promise<DismissalOutcome> {
    return this.dismissals.record(props, this.asks);
  }

  async resolveDismissed(
    props: DismissedRequestScope,
  ): Promise<AgentNeedsYouItem[]> {
    const ids = await this.dismissals.supersedable(
      props,
      this.items,
      this.asks,
    );
    return this.resolveWhere((item) => ids.has(item.id), 'answered');
  }

  dismissArtifactCard: NeedsYouItemRepository['dismissArtifactCard'] = (
    props,
  ) => this.cards.dismiss(props);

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
    return InMemoryItemDiagnostics.questionsSince({
      items: this.itemsIn(props.workspaceId),
      since: props.since,
    }).map((item) => ({
      item: this.withCurrentWhere(item),
      resolvedReason: this.resolvedReasons.get(item.id) ?? null,
    }));
  }

  async retiredSince(
    props: Parameters<NeedsYouItemRepository['retiredSince']>[0],
  ): Promise<RetiredItemCounts> {
    return InMemoryItemDiagnostics.retiredSince({
      items: this.itemsIn(props.workspaceId),
      since: props.since,
    });
  }

  /** The 100 newest open items that are neither lost agents nor artifacts to look at, plus the 100 newest of each of those, newest first together, as the Drizzle listing limits them. */
  async listOpen(props: {
    userId: string;
    workspaceId: string;
  }): Promise<NeedsYouItem[]> {
    const shown = await InMemoryItemListing.openFor({
      items: this.itemsIn(props.workspaceId),
      userId: props.userId,
      dismissals: this.dismissals,
      asks: this.asks,
      isShared: InMemoryNeedsYouItems.isAgentItem,
      owns: [
        ({ id, userId }) => this.breakSources.get(id)?.userId === userId,
        (item) => this.mentions.isFor(item),
        (item) => this.cards.isFor(item),
      ],
    });
    return Promise.all(
      shown.map(async (item) =>
        InMemoryNeedsYouItems.isAgentItem(item)
          ? InMemoryItemAsks.attach({
              lookup: this.asks,
              item: this.withCurrentWhere(item),
              workspaceId: props.workspaceId,
            })
          : item,
      ),
    );
  }

  private itemsIn(workspaceId: string): NeedsYouItem[] {
    return this.items.filter(
      (item) => this.workspaceIds.get(item.id) === workspaceId,
    );
  }

  private agentItemAmong(
    items: readonly NeedsYouItem[],
    id: string,
  ): AgentNeedsYouItem | null {
    const found = items.find((item) => item.id === id);
    return found !== undefined && InMemoryNeedsYouItems.isAgentItem(found)
      ? this.withCurrentWhere(found)
      : null;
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
