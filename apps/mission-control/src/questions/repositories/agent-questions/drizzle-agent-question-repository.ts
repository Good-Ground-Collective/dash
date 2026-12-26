import {
  type AgentAnswer,
  agentAnswerReasons,
  type AgentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';
import type { AgentQuestionRecord } from '#src/questions/contracts/agent-question-record.ts';
import type {
  MarkDeliveredResult,
  QuestionTransitionResult,
  RecordQuestionResult,
} from '#src/questions/contracts/agent-question-results.ts';
import type { AgentQuestionOutcome } from '#src/questions/definitions/agent-question-status/agent-question-status.ts';
import { AgentQuestionLookup } from '#src/questions/repositories/agent-questions/agent-question-lookup.ts';
import {
  agentQuestionClaimLimit,
  type AgentQuestionRepository,
} from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { AgentQuestionRows } from '#src/questions/repositories/agent-questions/agent-question-rows.ts';
import { AgentQuestionSessionScope } from '#src/questions/repositories/agent-questions/agent-question-session-scope.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

const drizzleAgentQuestionRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleAgentQuestionRepository implements AgentQuestionRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleAgentQuestionRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleAgentQuestionRepositoryPropsSchema.parse(props).database;
  }

  readonly listForSession: AgentQuestionRepository['listForSession'] = (
    props,
  ) => AgentQuestionLookup.ofSession({ executor: this.database.orm, ...props });

  readonly findInWorkspace: AgentQuestionRepository['findInWorkspace'] = (
    props,
  ) =>
    AgentQuestionLookup.inWorkspace({ executor: this.database.orm, ...props });

  async record(props: {
    id: string;
    principalId: string;
    sessionId: string;
    agentId: string | null;
    needsYouItemId: string | null;
    message: AgentQuestion;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<RecordQuestionResult> {
    const executor = props.transaction ?? this.database.orm;
    const [created] = await executor
      .insert(agentQuestionTable)
      .values({
        id: props.id,
        reportedBy: props.principalId,
        sessionId: props.sessionId,
        agentId: props.agentId,
        needsYouItemId: props.needsYouItemId,
        message: props.message,
      })
      .onConflictDoNothing()
      .returning();
    if (created !== undefined) {
      return { kind: 'recorded', question: AgentQuestionRows.record(created) };
    }

    const existing = await AgentQuestionLookup.byId(executor, props.id);
    if (existing === null || existing.principalId !== props.principalId) {
      return { kind: 'held_by_other_principal' };
    }
    return { kind: 'existing', question: existing };
  }

  async linkNeedsYouItem(props: {
    id: string;
    needsYouItemId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<void> {
    await (props.transaction ?? this.database.orm)
      .update(agentQuestionTable)
      .set({ needsYouItemId: props.needsYouItemId })
      .where(eq(agentQuestionTable.id, props.id));
  }

  find(id: string): Promise<AgentQuestionRecord | null> {
    return AgentQuestionLookup.byId(this.database.orm, id);
  }

  async listOpenForNeedsYouItem(
    needsYouItemId: string,
  ): Promise<AgentQuestionRecord[]> {
    const rows = await this.database.orm
      .select()
      .from(agentQuestionTable)
      .where(
        and(
          eq(agentQuestionTable.needsYouItemId, needsYouItemId),
          eq(agentQuestionTable.status, 'open'),
        ),
      )
      .orderBy(desc(agentQuestionTable.openedAt), desc(agentQuestionTable.id));
    return rows.map((row) => AgentQuestionRows.record(row));
  }

  async listOpenForSession(props: {
    principalId: string;
    sessionId: string;
  }): Promise<AgentQuestionRecord[]> {
    const rows = await this.database.orm
      .select()
      .from(agentQuestionTable)
      .where(
        and(
          eq(agentQuestionTable.reportedBy, props.principalId),
          eq(agentQuestionTable.sessionId, props.sessionId),
          eq(agentQuestionTable.status, 'open'),
        ),
      )
      .orderBy(desc(agentQuestionTable.openedAt), desc(agentQuestionTable.id));
    return rows.map((row) => AgentQuestionRows.record(row));
  }

  async findForPrincipal(
    id: string,
    principalId: string,
    transaction?: DatabaseExecutor | undefined,
  ): Promise<AgentQuestionRecord | null> {
    const found = await AgentQuestionLookup.byId(
      transaction ?? this.database.orm,
      id,
    );
    return found?.principalId === principalId ? found : null;
  }

  async answer(
    id: string,
    answer: AgentAnswer,
    userId: string,
  ): Promise<QuestionTransitionResult> {
    const now = new Date();
    const [row] = await this.database.orm
      .update(agentQuestionTable)
      .set({
        status: 'answered',
        answer,
        answeredIn: 'dash',
        answeredByUserId: userId,
        answeredAt: now,
      })
      .where(
        and(
          eq(agentQuestionTable.id, id),
          eq(agentQuestionTable.status, 'open'),
        ),
      )
      .returning();
    return this.transitionResult(this.database.orm, id, row);
  }

  close(
    id: string,
    outcome: 'answered' | 'withdrawn',
    answeredIn: 'terminal',
    answer?: AgentAnswer,
    transaction?: DatabaseExecutor | undefined,
  ): Promise<QuestionTransitionResult>;
  close(
    id: string,
    outcome: 'cancelled' | 'withdrawn',
    answeredIn: null,
  ): Promise<QuestionTransitionResult>;
  async close(
    id: string,
    outcome: AgentQuestionOutcome,
    answeredIn: 'terminal' | null,
    answer?: AgentAnswer,
    transaction?: DatabaseExecutor | undefined,
  ): Promise<QuestionTransitionResult> {
    const now = new Date();
    const [row] = await (transaction ?? this.database.orm)
      .update(agentQuestionTable)
      .set({
        status: outcome,
        answeredIn,
        answer: answer ?? null,
        answeredAt: outcome === 'answered' ? now : null,
        closedAt: now,
      })
      .where(
        and(
          eq(agentQuestionTable.id, id),
          eq(agentQuestionTable.status, 'open'),
        ),
      )
      .returning();
    return this.transitionResult(transaction ?? this.database.orm, id, row);
  }

  async answerWithdrawn(
    id: string,
    answer: AgentAnswer,
    transaction?: DatabaseExecutor | undefined,
  ): Promise<QuestionTransitionResult> {
    const executor = transaction ?? this.database.orm;
    const now = new Date();
    const [row] = await executor
      .update(agentQuestionTable)
      .set({
        status: 'answered',
        answer,
        answeredIn: 'terminal',
        answeredAt: now,
        closedAt: now,
      })
      .where(
        and(
          eq(agentQuestionTable.id, id),
          eq(agentQuestionTable.status, 'withdrawn'),
          eq(agentQuestionTable.answeredIn, 'terminal'),
          inArray(
            sql<string>`${agentQuestionTable.answer} -> 'payload' ->> 'reason'`,
            [...agentAnswerReasons],
          ),
        ),
      )
      .returning();
    return this.transitionResult(executor, id, row);
  }

  async cancelSession(
    principalId: string,
    sessionId: string,
    transaction?: DatabaseExecutor | undefined,
    sparing: readonly string[] = [],
  ): Promise<AgentQuestionRecord[]> {
    const rows = await (transaction ?? this.database.orm)
      .update(agentQuestionTable)
      .set({ status: 'cancelled', closedAt: new Date() })
      .where(
        AgentQuestionSessionScope.openUnspared({
          principalId,
          sessionId,
          sparing,
        }),
      )
      .returning();
    return rows.map((row) => AgentQuestionRows.record(row));
  }

  async claimAnswered(principalId: string): Promise<AgentQuestionRecord[]> {
    const rows = await this.database.orm
      .select()
      .from(agentQuestionTable)
      .where(
        and(
          eq(agentQuestionTable.reportedBy, principalId),
          eq(agentQuestionTable.status, 'answered'),
          eq(agentQuestionTable.answeredIn, 'dash'),
        ),
      )
      .orderBy(asc(agentQuestionTable.answeredAt), asc(agentQuestionTable.id))
      .limit(agentQuestionClaimLimit);
    return rows.map((row) => AgentQuestionRows.record(row));
  }

  async markDelivered(
    principalId: string,
    ids: readonly string[],
  ): Promise<MarkDeliveredResult> {
    if (ids.length === 0) {
      return { delivered: [], ignoredIds: [] };
    }

    const now = new Date();
    const rows = await this.database.orm
      .update(agentQuestionTable)
      .set({ status: 'delivered', deliveredAt: now, closedAt: now })
      .where(
        and(
          inArray(agentQuestionTable.id, [...ids]),
          eq(agentQuestionTable.reportedBy, principalId),
          eq(agentQuestionTable.status, 'answered'),
          eq(agentQuestionTable.answeredIn, 'dash'),
        ),
      )
      .returning();

    const deliveredIds = new Set(rows.map((row) => row.id));
    return {
      delivered: rows.map((row) => AgentQuestionRows.record(row)),
      ignoredIds: ids.filter((id) => !deliveredIds.has(id)),
    };
  }

  private async transitionResult(
    executor: DatabaseExecutor,
    id: string,
    changed: typeof agentQuestionTable.$inferSelect | undefined,
  ): Promise<QuestionTransitionResult> {
    if (changed !== undefined) {
      return { kind: 'changed', question: AgentQuestionRows.record(changed) };
    }

    const current = await AgentQuestionLookup.byId(executor, id);
    if (current === null) {
      return { kind: 'not_found' };
    }
    return { kind: 'not_open', question: current };
  }
}
