import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { NeedsYouItemAsks } from '#src/agents/repositories/needs-you-items/needs-you-item-asks.ts';
import type { AgentQuestionIntakeResult } from '#src/questions/contracts/agent-question-intake-result.ts';
import type { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import type { AgentQuestionIntakeRepository } from '#src/questions/repositories/agent-question-intake/agent-question-intake-repository.ts';
import { InMemoryNeedsYouItemQuestions } from '#src/questions/__tests__/support/in-memory-needs-you-item-questions.ts';
import { AgentQuestionLinking } from '#src/questions/repositories/agent-question-intake/agent-question-linking.ts';

const inMemoryAgentQuestionIntakePropsSchema = z.object({
  questions: z.custom<InMemoryAgentQuestions>(),
  items: z.custom<InMemoryNeedsYouItems>(),
});

/** Question intake over in-memory records, which need no transaction. Items it links also show their ask in the in-memory Needs you listing, as the Drizzle listing joins it. */
export class InMemoryAgentQuestionIntake implements AgentQuestionIntakeRepository {
  private readonly questions: InMemoryAgentQuestions;
  private readonly items: InMemoryNeedsYouItems;

  constructor(props: z.input<typeof inMemoryAgentQuestionIntakePropsSchema>) {
    const parsed = inMemoryAgentQuestionIntakePropsSchema.parse(props);
    this.questions = parsed.questions;
    this.items = parsed.items;
  }

  async intake(props: {
    principalId: string;
    message: AgentQuestion;
  }): Promise<AgentQuestionIntakeResult> {
    const result = await AgentQuestionLinking.link({
      questions: this.questions,
      items: this.items,
      questionItems: new InMemoryNeedsYouItemQuestions({ items: this.items }),
      ...props,
    });
    if (result.kind === 'recorded' && result.item !== null) {
      this.items.asks.set(result.item.id, NeedsYouItemAsks.of(result.question));
    }
    return result;
  }
}
