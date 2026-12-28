import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import type { AgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';

/** The item a question was asked under, as far as settling it needs to know. */
export type SettledItem = Pick<
  AgentNeedsYouItem,
  'id' | 'reportedBy' | 'sessionId' | 'agentId'
>;

/** Resolves the Needs you item an answered question was asked under, when nothing else is asked there. */
export class AgentQuestionSettling {
  /**
   * Locks the item's session or subagent rows `FOR SHARE`, then the item row `FOR UPDATE`, reads it
   * again under that lock, and resolves it as answered only while it is unresolved and no question
   * linked to it is open. Answers the items it resolved. The item lock is the one intake takes
   * before linking a question, so a question linked first is seen here and one that comes after
   * finds the item resolved. Runs on `transaction`.
   */
  static async resolveWhenNothingIsAsked(props: {
    items: Pick<NeedsYouItemRepository, 'lockParent' | 'resolveItem'>;
    questionItems: Pick<NeedsYouItemQuestions, 'lockItem'>;
    questions: Pick<AgentQuestionLinkRepository, 'hasOpenForNeedsYouItem'>;
    item: SettledItem;
    transaction: DatabaseExecutor;
  }): Promise<AgentNeedsYouItem[]> {
    const { items, questionItems, questions, item, transaction } = props;
    await items.lockParent({
      reportedBy: item.reportedBy,
      sessionId: item.sessionId,
      agentId: item.agentId,
      transaction,
    });

    const locked = await questionItems.lockItem({ id: item.id, transaction });
    if (locked === null || locked.resolvedAt !== null) return [];

    const asked = await questions.hasOpenForNeedsYouItem({
      needsYouItemId: item.id,
      transaction,
    });
    if (asked) return [];

    return items.resolveItem({ id: item.id, reason: 'answered', transaction });
  }
}
