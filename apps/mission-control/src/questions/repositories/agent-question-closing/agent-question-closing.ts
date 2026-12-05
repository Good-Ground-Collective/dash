import type { NeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { AgentQuestionClosingResult } from '#src/questions/contracts/agent-question-closing-result.ts';
import type { MailboxAnswer } from '#src/questions/contracts/mailbox-batch.ts';
import type { AgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { AgentQuestionSettling } from '#src/questions/repositories/agent-question-settlement/agent-question-settling.ts';

/** Closes a question its agent reported ended in the terminal and settles the Needs you item that asked it. */
export class AgentQuestionClosing {
  /** Closes the principal's open question, then settles its item as an answer in Dash does: resolved unless another open question is still linked to it. The session's row is locked before the question is written, so a session ending meanwhile never meets a half-closed question; the item's row lock then comes inside `AgentQuestionSettling`, shared with intake, so closes of questions sharing an item and an intake linking one run one at a time and the last close sees every other. Runs on `transaction` when given. */
  static async close(props: {
    questions: AgentQuestionRepository;
    links: Pick<AgentQuestionLinkRepository, 'hasOpenForNeedsYouItem'>;
    items: Pick<NeedsYouItemRepository, 'lockParent' | 'resolveItem'>;
    questionItems: Pick<NeedsYouItemQuestions, 'lockItem'>;
    principalId: string;
    answer: MailboxAnswer;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentQuestionClosingResult> {
    const { questions, links, items, questionItems, principalId, answer } =
      props;
    const { transaction } = props;
    const found = await questions.findForPrincipal(
      answer.payload.questionId,
      principalId,
      transaction,
    );
    if (found === null) {
      return { kind: 'not_found' };
    }

    await items.lockParent({
      reportedBy: principalId,
      sessionId: found.sessionId,
      agentId: found.agentId,
      transaction,
    });
    const closed = await questions.close(
      found.id,
      answer.payload.outcome,
      'terminal',
      answer,
      transaction,
    );
    if (closed.kind !== 'changed') {
      return { kind: 'already_closed' };
    }

    const itemId = closed.question.needsYouItemId;
    if (itemId === null) {
      return { kind: 'closed', question: closed.question, item: null };
    }
    const [item] = await AgentQuestionSettling.resolveWhenNothingIsAsked({
      items,
      questionItems,
      questions: links,
      item: {
        id: itemId,
        reportedBy: principalId,
        sessionId: found.sessionId,
        agentId: found.agentId,
      },
      transaction,
    });
    return { kind: 'closed', question: closed.question, item: item ?? null };
  }
}
