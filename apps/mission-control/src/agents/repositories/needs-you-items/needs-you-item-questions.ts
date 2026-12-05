import { and, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouResolvedReason } from '#src/agents/definitions/needs-you-resolved-reason/needs-you-resolved-reason.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import { NeedsYouItemSessions } from '#src/agents/repositories/needs-you-items/needs-you-item-sessions.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const drizzleNeedsYouItemQuestionsPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface NeedsYouItemQuestions {
  /** The open `needs_input` item of the session or subagent, or `null` when it has none. A session is its `(reportedBy, sessionId)`. Runs on `transaction` when given, and then locks the item `FOR UPDATE`, so a close resolving it commits first and the lookup then finds no open item. */
  findOpen(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem | null>;
  /** Locks the item row `FOR UPDATE` until `transaction` ends, so closes and intakes of questions sharing the item run one at a time. Take it after `lockParent`, so the session row lock always comes before the item row lock. */
  lock(props: {
    id: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<void>;
  /** Resolves the open `needs_input` item with this id for `reason`, and answers it, or `null` when it is not open or is of another kind. Runs on `transaction` when given. */
  resolve(props: {
    id: string;
    reason: NeedsYouResolvedReason;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem | null>;
}

export class DrizzleNeedsYouItemQuestions implements NeedsYouItemQuestions {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleNeedsYouItemQuestionsPropsSchema>) {
    this.database =
      drizzleNeedsYouItemQuestionsPropsSchema.parse(props).database;
  }

  async findOpen(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem | null> {
    const executor = props.transaction ?? this.database.orm;
    const query = executor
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
      );
    const rows = await (props.transaction === undefined
      ? query
      : query.for('update'));
    const [item] = await NeedsYouItemSessions.itemsOf({ executor, rows });
    return item ?? null;
  }

  async lock(props: {
    id: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<void> {
    await (props.transaction ?? this.database.orm)
      .select({ id: needsYouItemTable.id })
      .from(needsYouItemTable)
      .where(eq(needsYouItemTable.id, props.id))
      .for('update');
  }

  async resolve(props: {
    id: string;
    reason: NeedsYouResolvedReason;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentNeedsYouItem | null> {
    const executor = props.transaction ?? this.database.orm;
    const rows = await executor
      .update(needsYouItemTable)
      .set({ resolvedAt: sql`now()`, resolvedReason: props.reason })
      .where(
        and(
          eq(needsYouItemTable.id, props.id),
          eq(needsYouItemTable.kind, 'needs_input'),
          isNull(needsYouItemTable.resolvedAt),
        ),
      )
      .returning();
    const [item] = await NeedsYouItemSessions.itemsOf({ executor, rows });
    return item ?? null;
  }
}
