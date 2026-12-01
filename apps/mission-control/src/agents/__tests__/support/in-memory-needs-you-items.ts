import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type {
  AgentNeedsYouItem,
  JiraDueNeedsYouItem,
  NeedsYouItem,
  ObjectiveNeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import type { AgentNeedsYouKind } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import { endingStatuses } from '#src/agents/definitions/agent-ending-status/agent-ending-status.ts';
import type {
  InMemoryAgentRecords,
  InMemoryRollbackParticipant,
} from '#src/agents/__tests__/support/in-memory-agent-records.ts';
import type {
  DueJiraIssue,
  JiraDueReplacement,
} from '#src/agents/repositories/needs-you-items/needs-you-item-jira-issues.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';

/** Needs you items in memory, holding at most one open item per session or subagent as the Drizzle repository does. */
export class InMemoryNeedsYouItems
  implements NeedsYouItemRepository, InMemoryRollbackParticipant
{
  readonly items: NeedsYouItem[] = [];
  private readonly owners = new Map<string, string>();
  private readonly jiraSources = new Map<
    string,
    { userId: string; connectionId: string }
  >();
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
      where: this.whereOf(props),
      sessionSummary: this.sessionSummaryOf(props),
      openedAt: new Date().toISOString(),
      resolvedAt: null,
    };
    this.items.push(item);
    return this.withCurrentWhere(item);
  }

  async openForObjective(props: {
    userId: string;
    nodeId: string;
    title: string | null;
  }): Promise<ObjectiveNeedsYouItem | null> {
    const alreadyOpen = this.items.some(
      (item) =>
        item.kind === 'orphaned_objective' &&
        item.resolvedAt === null &&
        this.owners.get(item.id) === props.userId &&
        item.objective.nodeId === props.nodeId,
    );
    if (alreadyOpen) {
      return null;
    }

    const item: ObjectiveNeedsYouItem = {
      id: crypto.randomUUID(),
      kind: 'orphaned_objective',
      objective: { nodeId: props.nodeId, title: props.title },
      openedAt: new Date().toISOString(),
      resolvedAt: null,
    };
    this.items.push(item);
    this.owners.set(item.id, props.userId);
    return item;
  }

  async resolveForObjective(props: {
    userId: string;
    nodeId: string;
    transaction?: unknown;
  }): Promise<ObjectiveNeedsYouItem[]> {
    const resolved: ObjectiveNeedsYouItem[] = [];
    for (const [index, item] of this.items.entries()) {
      if (
        item.kind === 'orphaned_objective' &&
        item.resolvedAt === null &&
        this.owners.get(item.id) === props.userId &&
        item.objective.nodeId === props.nodeId
      ) {
        const closed = { ...item, resolvedAt: new Date().toISOString() };
        this.items[index] = closed;
        resolved.push(closed);
      }
    }
    return resolved;
  }

  async replaceJiraDue(props: {
    userId: string;
    connectionId: string;
    issues: readonly DueJiraIssue[];
    resolveDueBefore: string | null;
  }): Promise<JiraDueReplacement> {
    const open = this.items.flatMap((item, index) =>
      item.kind === 'jira_due_issue' &&
      item.resolvedAt === null &&
      this.jiraSources.get(item.id)?.connectionId === props.connectionId
        ? [{ item, index }]
        : [],
    );
    const found = new Set(props.issues.map(({ key }) => key));
    const result: JiraDueReplacement = {
      opened: [],
      changed: [],
      resolved: [],
    };

    for (const issue of props.issues) {
      const existing = open.find(({ item }) => item.issue.key === issue.key);
      if (existing === undefined) {
        const item: JiraDueNeedsYouItem = {
          id: crypto.randomUUID(),
          kind: 'jira_due_issue',
          issue: { ...issue },
          openedAt: new Date().toISOString(),
          resolvedAt: null,
        };
        this.items.push(item);
        this.jiraSources.set(item.id, {
          userId: props.userId,
          connectionId: props.connectionId,
        });
        result.opened.push(item);
      } else if (
        JSON.stringify(existing.item.issue) !== JSON.stringify(issue)
      ) {
        const updated = { ...existing.item, issue: { ...issue } };
        this.items[existing.index] = updated;
        result.changed.push(updated);
      }
    }

    for (const { item, index } of open) {
      const gone =
        !found.has(item.issue.key) &&
        (props.resolveDueBefore === null ||
          item.issue.dueDate < props.resolveDueBefore);
      if (gone) {
        const closed = { ...item, resolvedAt: new Date().toISOString() };
        this.items[index] = closed;
        result.resolved.push(closed);
      }
    }
    return result;
  }

  async resolveOne(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
  }): Promise<AgentNeedsYouItem[]> {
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
  }): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      (item) =>
        item.reportedBy === props.reportedBy &&
        item.sessionId === props.sessionId,
    );
  }

  async resolveStopped(props: {
    reportedBy: string;
    sessionId: string;
  }): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      (item) =>
        item.reportedBy === props.reportedBy &&
        item.sessionId === props.sessionId &&
        item.kind === 'stopped_responding',
    );
  }

  async findAgentItem(props: { id: string }) {
    const found = this.items.find((item) => item.id === props.id);
    return found !== undefined && InMemoryNeedsYouItems.isAgentItem(found)
      ? this.withCurrentWhere(found)
      : null;
  }

  async dismissStopped(props: { id: string }): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      (item) => item.id === props.id && item.kind === 'stopped_responding',
    );
  }

  async listOpen(props: { userId: string }): Promise<NeedsYouItem[]> {
    return this.items
      .filter(
        (item) =>
          item.resolvedAt === null &&
          (InMemoryNeedsYouItems.isAgentItem(item) ||
            this.owners.get(item.id) === props.userId ||
            this.jiraSources.get(item.id)?.userId === props.userId),
      )
      .toSorted((a, b) => b.openedAt.localeCompare(a.openedAt))
      .map((item) =>
        InMemoryNeedsYouItems.isAgentItem(item)
          ? this.withCurrentWhere(item)
          : item,
      );
  }

  /** The item with where its session runs now, as the Drizzle repository reads it when answering, not as it was when the item opened. */
  private withCurrentWhere(item: AgentNeedsYouItem): AgentNeedsYouItem {
    return {
      ...item,
      where: this.whereOf(item),
      sessionSummary: this.sessionSummaryOf(item),
    };
  }

  private sessionSummaryOf(props: {
    reportedBy: string;
    sessionId: string;
  }): AgentNeedsYouItem['sessionSummary'] {
    const own = this.records
      ?.sessionStates(props)
      .find((state) => state.agentId === null);
    if (own?.summary === null || own?.summary === undefined) return null;
    return { text: own.summary, shortText: own.shortSummary };
  }

  private whereOf(props: {
    reportedBy: string;
    sessionId: string;
  }): AgentNeedsYouItem['where'] {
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
      hue: source.hue,
    };
  }

  private resolveWhere(
    matches: (item: AgentNeedsYouItem) => boolean,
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
        resolved.push(this.withCurrentWhere(closed));
      }
    }
    return resolved;
  }

  private static isAgentItem(item: NeedsYouItem): item is AgentNeedsYouItem {
    return item.kind === 'needs_input' || item.kind === 'stopped_responding';
  }
}
