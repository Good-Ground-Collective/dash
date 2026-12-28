import {
  type AgentAnswer,
  type AgentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import { and, desc, eq } from 'drizzle-orm';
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
import { AgentQuestionDelivery } from '#src/questions/repositories/agent-questions/agent-question-delivery.ts';
import { AgentQuestionLookup } from '#src/questions/repositories/agent-questions/agent-question-lookup.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { AgentQuestionRows } from '#src/questions/repositories/agent-questions/agent-question-rows.ts';
import { AgentQuestionSessionScope } from '#src/questions/repositories/agent-questions/agent-question-session-scope.ts';
import { AgentQuestionTransitions } from '#src/questions/repositories/agent-questions/agent-question-transitions.ts';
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
  ) =>
    this.database.inWorkspace(props.workspaceId, (tx) =>
      AgentQuestionLookup.ofSession({ ...props, executor: tx }),
    );

  readonly findInWorkspace: AgentQuestionRepository['findInWorkspace'] = (
    props,
  ) =>
    this.database.inWorkspace(props.workspaceId, (tx) =>
      AgentQuestionLookup.inWorkspace({ ...props, executor: tx }),
    );

  async record(props: {
    id: string;
    principalId: string;
    sessionId: string;
    agentId: string | null;
    needsYouItemId: string | null;
    message: AgentQuestion;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<RecordQuestionResult> {
    const executor = props.transaction ?? this.database.system;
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
    await (props.transaction ?? this.database.system)
      .update(agentQuestionTable)
      .set({ needsYouItemId: props.needsYouItemId })
      .where(eq(agentQuestionTable.id, props.id));
  }

  find(id: string): Promise<AgentQuestionRecord | null> {
    return AgentQuestionLookup.byId(this.database.system, id);
  }

  async listOpenForNeedsYouItem(
    needsYouItemId: string,
    workspaceId: string,
  ): Promise<AgentQuestionRecord[]> {
    const rows = await this.database.inWorkspace(workspaceId, (tx) =>
      tx
        .select()
        .from(agentQuestionTable)
        .where(
          and(
            eq(agentQuestionTable.needsYouItemId, needsYouItemId),
            eq(agentQuestionTable.status, 'open'),
          ),
        )
        .orderBy(
          desc(agentQuestionTable.openedAt),
          desc(agentQuestionTable.id),
        ),
    );
    return rows.map((row) => AgentQuestionRows.record(row));
  }

  async listOpenForSession(props: {
    workspaceId: string;
    principalId: string;
    sessionId: string;
  }): Promise<AgentQuestionRecord[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(agentQuestionTable)
        .where(
          and(
            eq(agentQuestionTable.reportedBy, props.principalId),
            eq(agentQuestionTable.sessionId, props.sessionId),
            eq(agentQuestionTable.status, 'open'),
          ),
        )
        .orderBy(
          desc(agentQuestionTable.openedAt),
          desc(agentQuestionTable.id),
        ),
    );
    return rows.map((row) => AgentQuestionRows.record(row));
  }

  async findForPrincipal(
    id: string,
    principalId: string,
    transaction?: DatabaseExecutor | undefined,
    workspaceId?: string | undefined,
  ): Promise<AgentQuestionRecord | null> {
    const found = await this.within({ transaction, workspaceId }, (executor) =>
      AgentQuestionLookup.byId(executor, id),
    );
    return found?.principalId === principalId ? found : null;
  }

  answer(
    id: string,
    answer: AgentAnswer,
    userId: string,
    workspaceId: string,
  ): Promise<QuestionTransitionResult> {
    return this.database.inWorkspace(workspaceId, (tx) =>
      AgentQuestionTransitions.answerInDash({
        executor: tx,
        id,
        answer,
        userId,
      }),
    );
  }

  close(
    id: string,
    outcome: 'answered' | 'withdrawn',
    answeredIn: 'terminal',
    answer?: AgentAnswer,
    transaction?: DatabaseExecutor | undefined,
  ): Promise<QuestionTransitionResult> {
    return AgentQuestionTransitions.end({
      executor: transaction ?? this.database.system,
      id,
      outcome,
      answeredIn,
      answer,
    });
  }

  closeUnanswered(props: {
    id: string;
    outcome: 'cancelled' | 'withdrawn';
    workspaceId: string;
  }): Promise<QuestionTransitionResult> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      AgentQuestionTransitions.end({
        executor: tx,
        id: props.id,
        outcome: props.outcome,
        answeredIn: null,
      }),
    );
  }

  answerWithdrawn(
    id: string,
    answer: AgentAnswer,
    transaction?: DatabaseExecutor | undefined,
  ): Promise<QuestionTransitionResult> {
    return AgentQuestionTransitions.answerWithdrawn({
      executor: transaction ?? this.database.system,
      id,
      answer,
    });
  }

  async cancelSession(
    principalId: string,
    sessionId: string,
    transaction?: DatabaseExecutor | undefined,
    sparing: readonly string[] = [],
    workspaceId?: string | undefined,
  ): Promise<AgentQuestionRecord[]> {
    const rows = await this.within({ transaction, workspaceId }, (executor) =>
      executor
        .update(agentQuestionTable)
        .set({ status: 'cancelled', closedAt: new Date() })
        .where(
          AgentQuestionSessionScope.openUnspared({
            principalId,
            sessionId,
            sparing,
          }),
        )
        .returning(),
    );
    return rows.map((row) => AgentQuestionRows.record(row));
  }

  claimAnswered(
    principalId: string,
    workspaceId: string,
  ): Promise<AgentQuestionRecord[]> {
    return this.database.inWorkspace(workspaceId, (tx) =>
      AgentQuestionDelivery.claim({ executor: tx, principalId }),
    );
  }

  async markDelivered(
    principalId: string,
    ids: readonly string[],
    workspaceId: string,
  ): Promise<MarkDeliveredResult> {
    if (ids.length === 0) {
      return { delivered: [], ignoredIds: [] };
    }

    return this.database.inWorkspace(workspaceId, (tx) =>
      AgentQuestionDelivery.markDelivered({ executor: tx, principalId, ids }),
    );
  }

  /** Runs `work` on the caller's transaction, else in the workspace named, else as the owner. */
  private within<T>(
    scope: {
      transaction: DatabaseExecutor | undefined;
      workspaceId: string | undefined;
    },
    work: (executor: DatabaseExecutor) => Promise<T>,
  ): Promise<T> {
    if (scope.transaction !== undefined) return work(scope.transaction);
    if (scope.workspaceId !== undefined) {
      return this.database.inWorkspace(scope.workspaceId, work);
    }
    return work(this.database.system);
  }
}
