import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';

import type { AgentHeartbeatQuestion } from '#src/agents/contracts/agent-heartbeat.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { AgentQuestionIntakeResult } from '#src/questions/contracts/agent-question-intake-result.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

/** Stores a question and ties it to the Needs you item that asks the person. */
export class AgentQuestionLinking {
  /** Stores the question, and when it is new links it to the open `needs_input` item of its session or subagent, opening one when there is none. A session that can't take an item, because a lost-session item holds its slot or its session's own row or the subagent's own row has ended, leaves the question stored and unlinked. Runs on `transaction` when given. */
  static async link(props: {
    questions: AgentQuestionRepository;
    items: NeedsYouItemRepository;
    questionItems: NeedsYouItemQuestions;
    principalId: string;
    message: AgentQuestion;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentQuestionIntakeResult> {
    const {
      questions,
      items,
      questionItems,
      principalId,
      message,
      transaction,
    } = props;
    const { sessionId } = message.payload;
    const agentId = message.payload.agentId ?? null;
    const session = {
      reportedBy: principalId,
      sessionId,
      agentId,
      transaction,
    };

    const parentEnded = await items.lockParent(session);

    const recorded = await questions.record({
      id: message.id,
      principalId,
      sessionId,
      agentId,
      needsYouItemId: null,
      message,
      transaction,
    });
    if (recorded.kind !== 'recorded') {
      return recorded;
    }
    if (parentEnded) {
      return { kind: 'recorded', question: recorded.question, item: null };
    }

    const item = await AgentQuestionLinking.openItem({
      items,
      questionItems,
      session,
      message,
    });
    if (item === null) {
      return { kind: 'recorded', question: recorded.question, item: null };
    }

    await questions.linkNeedsYouItem({
      id: message.id,
      needsYouItemId: item.id,
      transaction,
    });
    return {
      kind: 'recorded',
      question: { ...recorded.question, needsYouItemId: item.id },
      item,
    };
  }

  private static async openItem(props: {
    items: NeedsYouItemRepository;
    questionItems: NeedsYouItemQuestions;
    session: {
      reportedBy: string;
      sessionId: string;
      agentId: string | null;
      transaction: DatabaseExecutor | undefined;
    };
    message: AgentQuestion;
  }): Promise<AgentNeedsYouItem | null> {
    const { items, questionItems, session } = props;
    const open = await questionItems.findOpen(session);
    if (open !== null) {
      return open;
    }

    const opened = await items.open({
      ...session,
      question: AgentQuestionLinking.headline(props.message),
      kind: 'needs_input',
    });
    return opened ?? questionItems.findOpen(session);
  }

  /** The first question in the shape a heartbeat reports, so pushes and older pages that read `question` have words to show. */
  private static headline(message: AgentQuestion): AgentHeartbeatQuestion {
    const [first] = message.payload.questions;
    return {
      text: first?.question ?? message.payload.context,
      options: first?.options.map(({ label, description }) =>
        description === undefined ? { label } : { label, description },
      ),
    };
  }
}
