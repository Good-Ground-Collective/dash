import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { desc, inArray } from 'drizzle-orm';

import type { NeedsYouAsk } from '#src/agents/contracts/needs-you-ask.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { AgentQuestionStatus } from '#src/questions/definitions/agent-question-status/agent-question-status.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

/** The questions agents asked through their mailbox, as the Needs you items they are linked to show them. */
export class NeedsYouItemAsks {
  /** The ask a stored question makes, answerable while the question is open. */
  static of(question: {
    id: string;
    message: AgentQuestion;
    status: AgentQuestionStatus;
  }): NeedsYouAsk {
    const { payload } = question.message;
    const ask: NeedsYouAsk = {
      questionId: question.id,
      context: payload.context,
      questions: payload.questions,
      blocking: payload.blocking,
      answerable: question.status === 'open',
    };
    if (payload.links !== undefined) {
      ask.links = payload.links;
    }
    return ask;
  }

  /** The items, each carrying the newest open question linked to it, or the newest linked question when none is open. Items no question is linked to are left as they are. */
  static async attach(props: {
    executor: DatabaseExecutor;
    items: AgentNeedsYouItem[];
  }): Promise<AgentNeedsYouItem[]> {
    if (props.items.length === 0) return props.items;

    const questions = await props.executor
      .select({
        id: agentQuestionTable.id,
        needsYouItemId: agentQuestionTable.needsYouItemId,
        message: agentQuestionTable.message,
        status: agentQuestionTable.status,
      })
      .from(agentQuestionTable)
      .where(
        inArray(
          agentQuestionTable.needsYouItemId,
          props.items.map((item) => item.id),
        ),
      )
      .orderBy(desc(agentQuestionTable.openedAt), desc(agentQuestionTable.id));

    return props.items.map((item) => {
      const linked = questions.filter(
        (question) => question.needsYouItemId === item.id,
      );
      const shown =
        linked.find((question) => question.status === 'open') ?? linked[0];
      return shown === undefined
        ? item
        : { ...item, ask: NeedsYouItemAsks.of(shown) };
    });
  }
}
