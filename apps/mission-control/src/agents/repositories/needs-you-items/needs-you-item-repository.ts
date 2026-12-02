import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type {
  AgentNeedsYouItem,
  NeedsYouItem,
  ObjectiveNeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import {
  type AgentNeedsYouKind,
  agentNeedsYouKinds,
} from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import {
  type DueJiraIssue,
  type JiraDueReplacement,
  NeedsYouItemJiraIssues,
} from '#src/agents/repositories/needs-you-items/needs-you-item-jira-issues.ts';
import {
  type MajorBreakRead,
  type MajorBreakReplacement,
  NeedsYouItemMajorBreaks,
} from '#src/agents/repositories/needs-you-items/needs-you-item-major-breaks.ts';
import { NeedsYouItemListing } from '#src/agents/repositories/needs-you-items/needs-you-item-listing.ts';
import { NeedsYouItemObjectives } from '#src/agents/repositories/needs-you-items/needs-you-item-objectives.ts';
import { NeedsYouItemSessions } from '#src/agents/repositories/needs-you-items/needs-you-item-sessions.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import {
  needsYouItemTable,
  openAgentItem,
} from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const drizzleNeedsYouItemRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface NeedsYouItemRepository {
  /** Opens an item of `kind` for the session or subagent unless it already has an open one, and answers `null` when it has. A subagent's item is not opened once its session's own row has ended. The caller takes that row's lock first with `lockParent`, before any item write, so no item row lock is ever held before the session row lock; `open` reads the row again under the same lock, and the session's ending heartbeat either comes first or finds the item and resolves it. A session is its `(reportedBy, sessionId)`. Runs on `transaction` when given. */
  open(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    question: AgentHeartbeatQuestion | null;
    kind: AgentNeedsYouKind;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem | null>;
  /** Locks the session's own row `FOR SHARE` until `transaction` ends, so its ending heartbeat's upsert waits. Call it before the first item write of a subagent's state, so the session row lock always comes before any item row lock. Runs on `transaction` when given. */
  lockParent(props: {
    reportedBy: string;
    sessionId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<void>;
  /** Resolves the open item of one session or subagent, and answers it, or nothing when it had none. Runs on `transaction` when given. */
  resolveOne(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]>;
  /** Resolves every open item of a session and its subagents. Runs on `transaction` when given. */
  resolveSession(props: {
    reportedBy: string;
    sessionId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]>;
  /** Resolves the open `stopped_responding` item of a session, and answers it, or nothing when it had none. Runs on `transaction` when given. */
  resolveStopped(props: {
    reportedBy: string;
    sessionId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]>;
  /** The agent item with this id, open or resolved, or `null` when there is none or it is not an agent item. */
  findAgentItem(props: { id: string }): Promise<AgentNeedsYouItem | null>;
  /** Dismisses the open `stopped_responding` item with this id, which resolves it for good, and answers it, or nothing when it is not open or is of another kind. A later loss of the session opens a new item, as `open` does for any resolved one. Runs on `transaction` when given. */
  dismissStopped(props: {
    id: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]>;
  /** Opens an `orphaned_objective` item for the person unless that objective already has an open one, and answers `null` when it has. Runs on `transaction` when given. */
  openForObjective(props: {
    userId: string;
    nodeId: string;
    title: string | null;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<ObjectiveNeedsYouItem | null>;
  /** Resolves the person's open `orphaned_objective` item for the node, and answers it, or nothing when it had none. Runs on `transaction` when given. */
  resolveForObjective(props: {
    userId: string;
    nodeId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<ObjectiveNeedsYouItem[]>;
  /** Makes the person's open `jira_due_issue` items for the connection match `issues`: opens the new ones, updates those whose summary, link or due date changed, and resolves the rest. A read cut short by its cap passes `resolveDueBefore`, the due date of the last issue it kept, and only open items due before that are resolved. Runs on `transaction` when given, else in one of its own. */
  replaceJiraDue(props: {
    userId: string;
    connectionId: string;
    issues: readonly DueJiraIssue[];
    resolveDueBefore: string | null;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<JiraDueReplacement>;
  /** Makes the person's open `major_break` items for the connection match one read: opens an item for each `broken` workflow that has none open, leaves one that has as it is, and resolves each open item `isOver` says is over. Runs on `transaction` when given, else in one of its own. */
  replaceMajorBreaks(
    props: MajorBreakRead & { transaction?: DatabaseExecutor | undefined },
  ): Promise<MajorBreakReplacement>;
  /** The 100 newest open items, newest first: every agent item, and only `userId`'s own objective, Jira and major break items. Each agent item carries `where` from its session as it is now, as do the items `open` and the resolve methods answer. */
  listOpen(props: { userId: string }): Promise<NeedsYouItem[]>;
}

export class DrizzleNeedsYouItemRepository implements NeedsYouItemRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleNeedsYouItemRepositoryPropsSchema>) {
    this.database =
      drizzleNeedsYouItemRepositoryPropsSchema.parse(props).database;
  }

  async open(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    question: AgentHeartbeatQuestion | null;
    kind: AgentNeedsYouKind;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem | null> {
    const executor = props.transaction ?? this.database.orm;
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

  async openForObjective(props: {
    userId: string;
    nodeId: string;
    title: string | null;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<ObjectiveNeedsYouItem | null> {
    return NeedsYouItemObjectives.open({
      executor: props.transaction ?? this.database.orm,
      userId: props.userId,
      nodeId: props.nodeId,
      title: props.title,
    });
  }

  async resolveForObjective(props: {
    userId: string;
    nodeId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<ObjectiveNeedsYouItem[]> {
    return NeedsYouItemObjectives.resolve({
      executor: props.transaction ?? this.database.orm,
      userId: props.userId,
      nodeId: props.nodeId,
    });
  }

  async replaceJiraDue(props: {
    userId: string;
    connectionId: string;
    issues: readonly DueJiraIssue[];
    resolveDueBefore: string | null;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<JiraDueReplacement> {
    const { transaction, ...replacing } = props;
    return this.within(transaction, (executor) =>
      NeedsYouItemJiraIssues.replace({ executor, ...replacing }),
    );
  }

  async replaceMajorBreaks(
    props: MajorBreakRead & { transaction?: DatabaseExecutor | undefined },
  ): Promise<MajorBreakReplacement> {
    const { transaction, ...replacing } = props;
    return this.within(transaction, (executor) =>
      NeedsYouItemMajorBreaks.replace({ executor, ...replacing }),
    );
  }

  async lockParent(props: {
    reportedBy: string;
    sessionId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<void> {
    await NeedsYouItemSessions.parentEnded({
      executor: props.transaction ?? this.database.orm,
      reportedBy: props.reportedBy,
      sessionId: props.sessionId,
    });
  }

  async resolveOne(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      and(
        eq(needsYouItemTable.reportedBy, props.reportedBy),
        eq(needsYouItemTable.sessionId, props.sessionId),
        eq(needsYouItemTable.agentId, NeedsYouItemRows.agentId(props.agentId)),
      ),
      props.transaction,
    );
  }

  async resolveSession(props: {
    reportedBy: string;
    sessionId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      and(
        eq(needsYouItemTable.reportedBy, props.reportedBy),
        eq(needsYouItemTable.sessionId, props.sessionId),
      ),
      props.transaction,
    );
  }

  async resolveStopped(props: {
    reportedBy: string;
    sessionId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      and(
        eq(needsYouItemTable.reportedBy, props.reportedBy),
        eq(needsYouItemTable.sessionId, props.sessionId),
        eq(needsYouItemTable.kind, 'stopped_responding'),
      ),
      props.transaction,
    );
  }

  async findAgentItem(props: {
    id: string;
  }): Promise<AgentNeedsYouItem | null> {
    const rows = await this.database.orm
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          eq(needsYouItemTable.id, props.id),
          inArray(needsYouItemTable.kind, agentNeedsYouKinds),
        ),
      );
    const [item] = await NeedsYouItemSessions.itemsOf({
      executor: this.database.orm,
      rows,
    });
    return item ?? null;
  }

  async dismissStopped(props: {
    id: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem[]> {
    return this.resolveWhere(
      and(
        eq(needsYouItemTable.id, props.id),
        eq(needsYouItemTable.kind, 'stopped_responding'),
      ),
      props.transaction,
    );
  }

  async listOpen(props: { userId: string }): Promise<NeedsYouItem[]> {
    return NeedsYouItemListing.openFor({
      executor: this.database.orm,
      userId: props.userId,
    });
  }

  private async within<T>(
    transaction: DatabaseExecutor | undefined,
    work: (executor: DatabaseExecutor) => Promise<T>,
  ): Promise<T> {
    if (transaction !== undefined) return work(transaction);
    return this.database.orm.transaction((own) => work(own));
  }

  private async resolveWhere(
    scope: ReturnType<typeof and>,
    transaction?: DatabaseExecutor,
  ): Promise<AgentNeedsYouItem[]> {
    const executor = transaction ?? this.database.orm;
    const rows = await executor
      .update(needsYouItemTable)
      .set({ resolvedAt: sql`now()` })
      .where(and(scope, isNull(needsYouItemTable.resolvedAt)))
      .returning();
    return NeedsYouItemSessions.itemsOf({ executor, rows });
  }
}
