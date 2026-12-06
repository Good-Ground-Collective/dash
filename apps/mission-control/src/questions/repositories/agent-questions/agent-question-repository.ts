import type {
  AgentAnswer,
  AgentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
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
import { AgentQuestionRows } from '#src/questions/repositories/agent-questions/agent-question-rows.ts';
import { AgentQuestionSessionScope } from '#src/questions/repositories/agent-questions/agent-question-session-scope.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

const drizzleAgentQuestionRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The most answers one claim hands a forwarder. */
export const agentQuestionClaimLimit = 100;

export interface AgentQuestionRepository {
  /** Stores a question the principal's agent asked. Recording an id that is already stored changes nothing and answers the stored question, unless another principal holds that id. */
  record(props: {
    id: string;
    principalId: string;
    sessionId: string;
    agentId: string | null;
    needsYouItemId: string | null;
    message: AgentQuestion;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<RecordQuestionResult>;
  /** Points a stored question at the Needs you item that asks the person. Runs on `transaction` when given. */
  linkNeedsYouItem(props: {
    id: string;
    needsYouItemId: string;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<void>;
  find(id: string): Promise<AgentQuestionRecord | null>;
  /** The open questions linked to the Needs you item, newest first, as the item's `asks` show them. */
  listOpenForNeedsYouItem(
    needsYouItemId: string,
  ): Promise<AgentQuestionRecord[]>;
  /** The question, or `null` when it does not exist or the principal did not ask it. */
  findForPrincipal(
    id: string,
    principalId: string,
    transaction?: DatabaseExecutor | undefined,
  ): Promise<AgentQuestionRecord | null>;
  /** Records a person's answer given in Dash, only while the question is open. */
  answer(
    id: string,
    answer: AgentAnswer,
    userId: string,
  ): Promise<QuestionTransitionResult>;
  /** Ends an open question without an answer from Dash, as the agent reported it from the terminal: answered there, or withdrawn. `answer` is the agent's own `agent.answer`, when it sent one. Closing a question that is no longer open leaves it as it is. Only these pairs type-check; an answer given in Dash goes through `answer`. */
  close(
    id: string,
    outcome: 'answered' | 'withdrawn',
    answeredIn: 'terminal',
    answer?: AgentAnswer,
    transaction?: DatabaseExecutor | undefined,
  ): Promise<QuestionTransitionResult>;
  /** Closes an open question Dash ended without the agent or a person: `cancelled` when its session ended, or `withdrawn` when its artifacts were refused. It was answered nowhere. */
  close(
    id: string,
    outcome: 'cancelled' | 'withdrawn',
    answeredIn: null,
  ): Promise<QuestionTransitionResult>;
  /** Cancels every open question of the principal's session, except those linked to an item in `sparing`, and answers the ones it cancelled. Runs on `transaction` when given. */
  cancelSession(
    principalId: string,
    sessionId: string,
    transaction?: DatabaseExecutor | undefined,
    sparing?: readonly string[] | undefined,
  ): Promise<AgentQuestionRecord[]>;
  /** The principal's questions answered in Dash and not yet delivered, oldest first and at most `agentQuestionClaimLimit`. It changes nothing, so a question not acknowledged comes back on the next claim. */
  claimAnswered(principalId: string): Promise<AgentQuestionRecord[]>;
  /** Marks the principal's answered questions among `ids` as delivered. Ids that are not the principal's, or not answered, are reported as ignored. */
  markDelivered(
    principalId: string,
    ids: readonly string[],
  ): Promise<MarkDeliveredResult>;
}

export class DrizzleAgentQuestionRepository implements AgentQuestionRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleAgentQuestionRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleAgentQuestionRepositoryPropsSchema.parse(props).database;
  }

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

    const existing = await this.findOn(executor, props.id);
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

  async find(id: string): Promise<AgentQuestionRecord | null> {
    return this.findOn(this.database.orm, id);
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

  async findForPrincipal(
    id: string,
    principalId: string,
    transaction?: DatabaseExecutor | undefined,
  ): Promise<AgentQuestionRecord | null> {
    const found = await this.findOn(transaction ?? this.database.orm, id);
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

  private async findOn(
    executor: DatabaseExecutor,
    id: string,
  ): Promise<AgentQuestionRecord | null> {
    const [row] = await executor
      .select()
      .from(agentQuestionTable)
      .where(eq(agentQuestionTable.id, id));
    return row === undefined ? null : AgentQuestionRows.record(row);
  }

  private async transitionResult(
    executor: DatabaseExecutor,
    id: string,
    changed: typeof agentQuestionTable.$inferSelect | undefined,
  ): Promise<QuestionTransitionResult> {
    if (changed !== undefined) {
      return { kind: 'changed', question: AgentQuestionRows.record(changed) };
    }

    const current = await this.findOn(executor, id);
    if (current === null) {
      return { kind: 'not_found' };
    }
    return { kind: 'not_open', question: current };
  }
}
