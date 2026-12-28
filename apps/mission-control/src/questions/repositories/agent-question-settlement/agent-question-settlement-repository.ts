import { z } from 'zod';

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import {
  AgentQuestionSettling,
  type SettledItem,
} from '#src/questions/repositories/agent-question-settlement/agent-question-settling.ts';
import type { AgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';

const drizzleAgentQuestionSettlementPropsSchema = z.object({
  database: z.custom<Database>(),
  questions:
    z.custom<Pick<AgentQuestionLinkRepository, 'hasOpenForNeedsYouItem'>>(),
  items: z.custom<Pick<NeedsYouItemRepository, 'lockParent' | 'resolveItem'>>(),
  questionItems: z.custom<Pick<NeedsYouItemQuestions, 'lockItem'>>(),
});

export interface AgentQuestionSettlementRepository {
  /** Resolves the item as answered when it is still unresolved and no question linked to it is open, and answers the items it resolved, none otherwise. The check and the resolution run in one transaction under the item's row lock, so a question intake links meanwhile is never left open on a resolved item. */
  resolveWhenNothingIsAsked(
    item: SettledItem,
    workspaceId: string,
  ): Promise<AgentNeedsYouItem[]>;
}

export class DrizzleAgentQuestionSettlementRepository implements AgentQuestionSettlementRepository {
  private readonly database: Database;
  private readonly questions: Pick<
    AgentQuestionLinkRepository,
    'hasOpenForNeedsYouItem'
  >;
  private readonly items: Pick<
    NeedsYouItemRepository,
    'lockParent' | 'resolveItem'
  >;
  private readonly questionItems: Pick<NeedsYouItemQuestions, 'lockItem'>;

  constructor(
    props: z.input<typeof drizzleAgentQuestionSettlementPropsSchema>,
  ) {
    const parsed = drizzleAgentQuestionSettlementPropsSchema.parse(props);
    this.database = parsed.database;
    this.questions = parsed.questions;
    this.items = parsed.items;
    this.questionItems = parsed.questionItems;
  }

  async resolveWhenNothingIsAsked(
    item: SettledItem,
    workspaceId: string,
  ): Promise<AgentNeedsYouItem[]> {
    return this.database.inWorkspace(workspaceId, (transaction) =>
      AgentQuestionSettling.resolveWhenNothingIsAsked({
        items: this.items,
        questionItems: this.questionItems,
        questions: this.questions,
        item,
        transaction,
      }),
    );
  }
}
