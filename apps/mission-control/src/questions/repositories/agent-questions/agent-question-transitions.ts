import {
  type AgentAnswer,
  agentAnswerReasons,
} from '@good-ground-collective/agentic-communication-standards';
import { and, eq, inArray, sql } from 'drizzle-orm';

import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { QuestionTransitionResult } from '#src/questions/contracts/agent-question-results.ts';
import type { AgentQuestionOutcome } from '#src/questions/definitions/agent-question-status/agent-question-status.ts';
import { AgentQuestionLookup } from '#src/questions/repositories/agent-questions/agent-question-lookup.ts';
import { AgentQuestionRows } from '#src/questions/repositories/agent-questions/agent-question-rows.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

/** Moving one question to how it ended, on the executor its caller chose. */
export class AgentQuestionTransitions {
  static async answerInDash(props: {
    executor: DatabaseExecutor;
    id: string;
    answer: AgentAnswer;
    userId: string;
  }): Promise<QuestionTransitionResult> {
    const [row] = await props.executor
      .update(agentQuestionTable)
      .set({
        status: 'answered',
        answer: props.answer,
        answeredIn: 'dash',
        answeredByUserId: props.userId,
        answeredAt: new Date(),
      })
      .where(AgentQuestionTransitions.open(props.id))
      .returning();
    return AgentQuestionTransitions.result({ ...props, changed: row });
  }

  /** Ends an open question in the terminal, or without an answer. */
  static async end(props: {
    executor: DatabaseExecutor;
    id: string;
    outcome: AgentQuestionOutcome;
    answeredIn: 'terminal' | null;
    answer?: AgentAnswer | undefined;
  }): Promise<QuestionTransitionResult> {
    const now = new Date();
    const [row] = await props.executor
      .update(agentQuestionTable)
      .set({
        status: props.outcome,
        answeredIn: props.answeredIn,
        answer: props.answer ?? null,
        answeredAt: props.outcome === 'answered' ? now : null,
        closedAt: now,
      })
      .where(AgentQuestionTransitions.open(props.id))
      .returning();
    return AgentQuestionTransitions.result({ ...props, changed: row });
  }

  static async answerWithdrawn(props: {
    executor: DatabaseExecutor;
    id: string;
    answer: AgentAnswer;
  }): Promise<QuestionTransitionResult> {
    const now = new Date();
    const [row] = await props.executor
      .update(agentQuestionTable)
      .set({
        status: 'answered',
        answer: props.answer,
        answeredIn: 'terminal',
        answeredAt: now,
        closedAt: now,
      })
      .where(
        and(
          eq(agentQuestionTable.id, props.id),
          eq(agentQuestionTable.status, 'withdrawn'),
          eq(agentQuestionTable.answeredIn, 'terminal'),
          inArray(
            sql<string>`${agentQuestionTable.answer} -> 'payload' ->> 'reason'`,
            [...agentAnswerReasons],
          ),
        ),
      )
      .returning();
    return AgentQuestionTransitions.result({ ...props, changed: row });
  }

  private static open(id: string) {
    return and(
      eq(agentQuestionTable.id, id),
      eq(agentQuestionTable.status, 'open'),
    );
  }

  private static async result(props: {
    executor: DatabaseExecutor;
    id: string;
    changed: typeof agentQuestionTable.$inferSelect | undefined;
  }): Promise<QuestionTransitionResult> {
    if (props.changed !== undefined) {
      return {
        kind: 'changed',
        question: AgentQuestionRows.record(props.changed),
      };
    }

    const current = await AgentQuestionLookup.byId(props.executor, props.id);
    if (current === null) {
      return { kind: 'not_found' };
    }
    return { kind: 'not_open', question: current };
  }
}
