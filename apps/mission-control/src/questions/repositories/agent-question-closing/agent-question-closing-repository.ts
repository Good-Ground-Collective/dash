import { z } from 'zod';

import type { NeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { AgentQuestionClosingResult } from '#src/questions/contracts/agent-question-closing-result.ts';
import type { MailboxAnswer } from '#src/questions/contracts/mailbox-batch.ts';
import { AgentQuestionClosing } from '#src/questions/repositories/agent-question-closing/agent-question-closing.ts';
import type { AgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

const drizzleAgentQuestionClosingPropsSchema = z.object({
  database: z.custom<Database>(),
  questions: z.custom<AgentQuestionRepository>(),
  links:
    z.custom<Pick<AgentQuestionLinkRepository, 'hasOpenForNeedsYouItem'>>(),
  items: z.custom<Pick<NeedsYouItemRepository, 'lockParent' | 'resolveItem'>>(),
  questionItems: z.custom<Pick<NeedsYouItemQuestions, 'lockItem'>>(),
});

export interface AgentQuestionClosingRepository {
  /** Closes the principal's open question as its agent reported it from the terminal, answered there or withdrawn, and resolves the Needs you item that asked it unless another open question is still linked to that item, all in one transaction so a closed question never leaves its item waiting. Settling the item is the same locked check-and-resolve an answer in Dash runs. A question already closed, whoever closed it, is left as it is: the first writer wins. The one exception is a question withdrawn by its agent (see `AgentQuestionWithdrawal.byAgent`), which a terminal answer turns into an answered one, once. */
  closeFromTerminal(props: {
    principalId: string;
    workspaceId: string;
    answer: MailboxAnswer;
  }): Promise<AgentQuestionClosingResult>;
}

export class DrizzleAgentQuestionClosingRepository implements AgentQuestionClosingRepository {
  private readonly database: Database;
  private readonly questions: AgentQuestionRepository;
  private readonly links: Pick<
    AgentQuestionLinkRepository,
    'hasOpenForNeedsYouItem'
  >;
  private readonly items: Pick<
    NeedsYouItemRepository,
    'lockParent' | 'resolveItem'
  >;
  private readonly questionItems: Pick<NeedsYouItemQuestions, 'lockItem'>;

  constructor(props: z.input<typeof drizzleAgentQuestionClosingPropsSchema>) {
    const parsed = drizzleAgentQuestionClosingPropsSchema.parse(props);
    this.database = parsed.database;
    this.questions = parsed.questions;
    this.links = parsed.links;
    this.items = parsed.items;
    this.questionItems = parsed.questionItems;
  }

  async closeFromTerminal(props: {
    principalId: string;
    workspaceId: string;
    answer: MailboxAnswer;
  }): Promise<AgentQuestionClosingResult> {
    return this.database.inWorkspace(props.workspaceId, (transaction) =>
      AgentQuestionClosing.close({
        questions: this.questions,
        links: this.links,
        items: this.items,
        questionItems: this.questionItems,
        transaction,
        ...props,
      }),
    );
  }
}
