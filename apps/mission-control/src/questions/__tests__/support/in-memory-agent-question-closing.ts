import { z } from 'zod';

import { inMemoryExecutor } from '#src/platform/__tests__/support/in-memory-executor.ts';
import type { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import type { AgentQuestionClosingResult } from '#src/questions/contracts/agent-question-closing-result.ts';
import type { MailboxAnswer } from '#src/questions/contracts/mailbox-batch.ts';
import { InMemoryNeedsYouItemQuestions } from '#src/questions/__tests__/support/in-memory-needs-you-item-questions.ts';
import type { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import { AgentQuestionClosing } from '#src/questions/repositories/agent-question-closing/agent-question-closing.ts';
import type { AgentQuestionClosingRepository } from '#src/questions/repositories/agent-question-closing/agent-question-closing-repository.ts';

const inMemoryAgentQuestionClosingPropsSchema = z.object({
  questions: z.custom<InMemoryAgentQuestions>(),
  items: z.custom<InMemoryNeedsYouItems>(),
});

/** Terminal closes over in-memory records, which need no transaction. */
export class InMemoryAgentQuestionClosing implements AgentQuestionClosingRepository {
  private readonly questions: InMemoryAgentQuestions;
  private readonly items: InMemoryNeedsYouItems;

  constructor(props: z.input<typeof inMemoryAgentQuestionClosingPropsSchema>) {
    const parsed = inMemoryAgentQuestionClosingPropsSchema.parse(props);
    this.questions = parsed.questions;
    this.items = parsed.items;
  }

  closeFromTerminal(props: {
    principalId: string;
    answer: MailboxAnswer;
  }): Promise<AgentQuestionClosingResult> {
    return AgentQuestionClosing.close({
      questions: this.questions,
      links: this.questions,
      items: this.items,
      questionItems: new InMemoryNeedsYouItemQuestions({ items: this.items }),
      ...props,
      transaction: inMemoryExecutor,
    });
  }
}
