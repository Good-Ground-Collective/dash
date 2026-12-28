import { z } from 'zod';

import { inMemoryExecutor } from '#src/platform/__tests__/support/in-memory-executor.ts';
import type { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import { InMemoryNeedsYouItemQuestions } from '#src/questions/__tests__/support/in-memory-needs-you-item-questions.ts';
import type { AgentQuestionSettlementRepository } from '#src/questions/repositories/agent-question-settlement/agent-question-settlement-repository.ts';
import {
  AgentQuestionSettling,
  type SettledItem,
} from '#src/questions/repositories/agent-question-settlement/agent-question-settling.ts';

const inMemoryAgentQuestionSettlementPropsSchema = z.object({
  questions: z.custom<InMemoryAgentQuestions>(),
  items: z.custom<InMemoryNeedsYouItems>(),
});

/** Question settlement over in-memory records, which need no transaction. */
export class InMemoryAgentQuestionSettlement implements AgentQuestionSettlementRepository {
  private readonly questions: InMemoryAgentQuestions;
  private readonly items: InMemoryNeedsYouItems;

  constructor(
    props: z.input<typeof inMemoryAgentQuestionSettlementPropsSchema>,
  ) {
    const parsed = inMemoryAgentQuestionSettlementPropsSchema.parse(props);
    this.questions = parsed.questions;
    this.items = parsed.items;
  }

  async resolveWhenNothingIsAsked(
    item: SettledItem,
  ): Promise<AgentNeedsYouItem[]> {
    return AgentQuestionSettling.resolveWhenNothingIsAsked({
      items: this.items,
      questionItems: new InMemoryNeedsYouItemQuestions({ items: this.items }),
      questions: this.questions,
      item,
      transaction: inMemoryExecutor,
    });
  }
}
