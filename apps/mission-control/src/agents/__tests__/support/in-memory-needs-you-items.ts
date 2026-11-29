import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouKind } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import { endingStatuses } from '#src/agents/definitions/agent-ending-status/agent-ending-status.ts';
import type {
  InMemoryAgentRecords,
  InMemoryRollbackParticipant,
} from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';

/** Needs you items in memory, holding at most one open item per session or subagent as the Drizzle repository does. */
export class InMemoryNeedsYouItems
  implements NeedsYouItemRepository, InMemoryRollbackParticipant
{
  readonly items: NeedsYouItem[] = [];
  private readonly records: InMemoryAgentRecords | undefined;

  /** `records` is where a subagent's session is looked up, to refuse an item once that session has ended. */
  constructor(props: { records?: InMemoryAgentRecords } = {}) {
    this.records = props.records;
    props.records?.enlist(this);
  }

  snapshot(): () => void {
    const before = [...this.items];
    return () => this.items.splice(0, this.items.length, ...before);
  }

  /** Rows are not locked in memory. */
  async lockParent(): Promise<void> {}

  async open(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    question: AgentHeartbeatQuestion | null;
    kind: NeedsYouKind;
  }): Promise<NeedsYouItem | null> {
    const parentStatus =
      props.agentId === null
        ? null
        : (this.records?.parentStatus(props) ?? null);
    if (parentStatus !== null && endingStatuses.includes(parentStatus)) {
      return null;
    }

    const alreadyOpen = this.items.some(
      (item) =>
        item.resolvedAt === null &&
        item.reportedBy === props.reportedBy &&
        item.sessionId === props.sessionId &&
        item.agentId === props.agentId,
    );
    if (alreadyOpen) {
      return null;
    }

    const item: NeedsYouItem = {
      id: crypto.randomUUID(),
      reportedBy: props.reportedBy,
      sessionId: props.sessionId,
      agentId: props.agentId,
      question: props.question,
      kind: props.kind,
      where: this.whereOf(props),
      openedAt: new Date().toISOString(),
      resolvedAt: null,
    };
    this.items.push(item);
    return this.withCurrentWhere(item);
  }

  async resolveOne(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
  }): Promise<NeedsYouItem[]> {
    return this.resolveWhere(
      (item) =>
        item.reportedBy === props.reportedBy &&
        item.sessionId === props.sessionId &&
        item.agentId === props.agentId,
    );
  }

  async resolveSession(props: {
    reportedBy: string;
    sessionId: string;
  }): Promise<NeedsYouItem[]> {
    return this.resolveWhere(
      (item) =>
        item.reportedBy === props.reportedBy &&
        item.sessionId === props.sessionId,
    );
  }

  async resolveStopped(props: {
    reportedBy: string;
    sessionId: string;
  }): Promise<NeedsYouItem[]> {
    return this.resolveWhere(
      (item) =>
        item.reportedBy === props.reportedBy &&
        item.sessionId === props.sessionId &&
        item.kind === 'stopped_responding',
    );
  }

  async listOpen(): Promise<NeedsYouItem[]> {
    return this.items
      .filter((item) => item.resolvedAt === null)
      .toSorted((a, b) => b.openedAt.localeCompare(a.openedAt))
      .map((item) => this.withCurrentWhere(item));
  }

  /** The item with where its session runs now, as the Drizzle repository reads it when answering, not as it was when the item opened. */
  private withCurrentWhere(item: NeedsYouItem): NeedsYouItem {
    return { ...item, where: this.whereOf(item) };
  }

  private whereOf(props: {
    reportedBy: string;
    sessionId: string;
  }): NeedsYouItem['where'] {
    const states = this.records?.sessionStates(props) ?? [];
    const own = states.find((state) => state.agentId === null);
    const source =
      own ??
      states.toSorted(
        (a, b) =>
          a.startedAt.localeCompare(b.startedAt) ||
          (a.agentId ?? '').localeCompare(b.agentId ?? ''),
      )[0];

    if (source === undefined) return null;

    return {
      harness: source.harness,
      machine: own?.machine ?? null,
      benchId: source.benchId,
      reporterName: source.reporterName,
    };
  }

  private resolveWhere(
    matches: (item: NeedsYouItem) => boolean,
  ): NeedsYouItem[] {
    const resolved: NeedsYouItem[] = [];
    for (const [index, item] of this.items.entries()) {
      if (item.resolvedAt === null && matches(item)) {
        const closed = { ...item, resolvedAt: new Date().toISOString() };
        this.items[index] = closed;
        resolved.push(this.withCurrentWhere(closed));
      }
    }
    return resolved;
  }
}
