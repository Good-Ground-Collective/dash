import { z } from 'zod';

import type { NeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { AgentQuestionClosingResult } from '#src/questions/contracts/agent-question-closing-result.ts';
import type { MailboxAnswer } from '#src/questions/contracts/mailbox-batch.ts';
import { AgentQuestionClosing } from '#src/questions/repositories/agent-question-closing/agent-question-closing.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

const drizzleAgentQuestionClosingPropsSchema = z.object({
  database: z.custom<Database>(),
  questions: z.custom<AgentQuestionRepository>(),
  items: z.custom<NeedsYouItemRepository>(),
  questionItems: z.custom<NeedsYouItemQuestions>(),
});

export interface AgentQuestionClosingRepository {
  /** Closes the principal's open question as its agent reported it from the terminal, answered there or withdrawn, and resolves the Needs you item that asked it unless another open question is still linked to that item, all in one transaction so a closed question never leaves its item waiting. A question already closed, whoever closed it, is left as it is: the first writer wins. */
  closeFromTerminal(props: {
    principalId: string;
    answer: MailboxAnswer;
  }): Promise<AgentQuestionClosingResult>;
}

export class DrizzleAgentQuestionClosingRepository implements AgentQuestionClosingRepository {
  private readonly database: Database;
  private readonly questions: AgentQuestionRepository;
  private readonly items: NeedsYouItemRepository;
  private readonly questionItems: NeedsYouItemQuestions;

  constructor(props: z.input<typeof drizzleAgentQuestionClosingPropsSchema>) {
    const parsed = drizzleAgentQuestionClosingPropsSchema.parse(props);
    this.database = parsed.database;
    this.questions = parsed.questions;
    this.items = parsed.items;
    this.questionItems = parsed.questionItems;
  }

  async closeFromTerminal(props: {
    principalId: string;
    answer: MailboxAnswer;
  }): Promise<AgentQuestionClosingResult> {
    return this.database.orm.transaction((transaction) =>
      AgentQuestionClosing.close({
        questions: this.questions,
        items: this.items,
        questionItems: this.questionItems,
        transaction,
        ...props,
      }),
    );
  }
}
