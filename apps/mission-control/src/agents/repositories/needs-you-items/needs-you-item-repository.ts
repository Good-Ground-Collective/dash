import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { endingStatuses } from '#src/agents/definitions/agent-ending-status/agent-ending-status.ts';
import type { NeedsYouKind } from '#src/agents/definitions/needs-you-kind/needs-you-kind.ts';
import {
  agentSessionTable,
  parentAgentId,
} from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

/** The most open items `listOpen` answers. */
const openItemLimit = 100;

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
    kind: NeedsYouKind;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<NeedsYouItem | null>;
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
  }): Promise<NeedsYouItem[]>;
  /** Resolves every open item of a session and its subagents. Runs on `transaction` when given. */
  resolveSession(props: {
    reportedBy: string;
    sessionId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<NeedsYouItem[]>;
  /** Resolves the open `stopped_responding` item of a session, and answers it, or nothing when it had none. Runs on `transaction` when given. */
  resolveStopped(props: {
    reportedBy: string;
    sessionId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<NeedsYouItem[]>;
  /** The 100 newest open items, newest first. Each carries `where` from its session as it is now, as do the items `open` and the resolve methods answer. */
  listOpen(): Promise<NeedsYouItem[]>;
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
    kind: NeedsYouKind;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<NeedsYouItem | null> {
    const executor = props.transaction ?? this.database.orm;
    if (
      props.agentId !== null &&
      (await DrizzleNeedsYouItemRepository.parentEnded({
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
        where: isNull(needsYouItemTable.resolvedAt),
      })
      .returning();
    if (row === undefined) return null;

    const [item] = await DrizzleNeedsYouItemRepository.withWhere({
      executor,
      rows: [row],
    });
    return item ?? null;
  }

  async lockParent(props: {
    reportedBy: string;
    sessionId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<void> {
    await DrizzleNeedsYouItemRepository.parentEnded({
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
  }): Promise<NeedsYouItem[]> {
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
  }): Promise<NeedsYouItem[]> {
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
  }): Promise<NeedsYouItem[]> {
    return this.resolveWhere(
      and(
        eq(needsYouItemTable.reportedBy, props.reportedBy),
        eq(needsYouItemTable.sessionId, props.sessionId),
        eq(needsYouItemTable.kind, 'stopped_responding'),
      ),
      props.transaction,
    );
  }

  async listOpen(): Promise<NeedsYouItem[]> {
    const rows = await this.database.orm
      .select()
      .from(needsYouItemTable)
      .where(isNull(needsYouItemTable.resolvedAt))
      .orderBy(desc(needsYouItemTable.openedAt), desc(needsYouItemTable.id))
      .limit(openItemLimit);
    return DrizzleNeedsYouItemRepository.withWhere({
      executor: this.database.orm,
      rows,
    });
  }

  private async resolveWhere(
    scope: ReturnType<typeof and>,
    transaction?: DatabaseExecutor,
  ): Promise<NeedsYouItem[]> {
    const executor = transaction ?? this.database.orm;
    const rows = await executor
      .update(needsYouItemTable)
      .set({ resolvedAt: sql`now()` })
      .where(and(scope, isNull(needsYouItemTable.resolvedAt)))
      .returning();
    return DrizzleNeedsYouItemRepository.withWhere({ executor, rows });
  }

  /** The rows as items, each with where its session runs, read from the session's own row or else a subagent's. */
  private static async withWhere(props: {
    executor: DatabaseExecutor;
    rows: (typeof needsYouItemTable.$inferSelect)[];
  }): Promise<NeedsYouItem[]> {
    if (props.rows.length === 0) return [];

    const sessions = await props.executor
      .select()
      .from(agentSessionTable)
      .where(
        or(
          ...props.rows.map((row) =>
            and(
              eq(agentSessionTable.reportedBy, row.reportedBy),
              eq(agentSessionTable.sessionId, row.sessionId),
            ),
          ),
        ),
      );

    return props.rows.map((row) =>
      NeedsYouItemRows.item(
        row,
        sessions.filter(
          (session) =>
            session.reportedBy === row.reportedBy &&
            session.sessionId === row.sessionId,
        ),
      ),
    );
  }

  /** Reads the session's own row `FOR SHARE`, so its ending heartbeat's upsert waits for the caller's transaction. */
  private static async parentEnded(props: {
    executor: DatabaseExecutor;
    reportedBy: string;
    sessionId: string;
  }): Promise<boolean> {
    const [parent] = await props.executor
      .select({ status: agentSessionTable.status })
      .from(agentSessionTable)
      .where(
        and(
          eq(agentSessionTable.reportedBy, props.reportedBy),
          eq(agentSessionTable.sessionId, props.sessionId),
          eq(agentSessionTable.agentId, parentAgentId),
        ),
      )
      .for('share');
    return parent !== undefined && endingStatuses.includes(parent.status);
  }
}
