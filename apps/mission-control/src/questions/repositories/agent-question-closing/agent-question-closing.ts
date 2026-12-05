import type { NeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { AgentQuestionClosingResult } from '#src/questions/contracts/agent-question-closing-result.ts';
import type { MailboxAnswer } from '#src/questions/contracts/mailbox-batch.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

/** Closes a question its agent reported ended in the terminal and settles the Needs you item that asked it. */
export class AgentQuestionClosing {
  /** Closes the principal's open question, and resolves its item unless another open question is still linked to it. The session's row is locked first and then the item's row `FOR UPDATE`, so closes of questions sharing an item, and an intake linking one, run one at a time and the last close sees every other. Runs on `transaction` when given. */
  static async close(props: {
    questions: AgentQuestionRepository;
    items: NeedsYouItemRepository;
    questionItems: NeedsYouItemQuestions;
    principalId: string;
    answer: MailboxAnswer;
    transaction?: DatabaseExecutor | undefined;
  }): Promise<AgentQuestionClosingResult> {
    const {
      questions,
      items,
      questionItems,
      principalId,
      answer,
      transaction,
    } = props;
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
    if (found.needsYouItemId !== null) {
      await questionItems.lock({ id: found.needsYouItemId, transaction });
    }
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
    if (
      itemId === null ||
      (await questions.hasOpenForItem(itemId, transaction))
    ) {
      return { kind: 'closed', question: closed.question, item: null };
    }
    const item = await questionItems.resolve({
      id: itemId,
      reason: 'answered',
      transaction,
    });
    return { kind: 'closed', question: closed.question, item };
  }
}
