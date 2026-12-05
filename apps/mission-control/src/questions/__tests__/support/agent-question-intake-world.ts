import { DrizzleNeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { DrizzleAgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import { DrizzleAgentQuestionSettlementRepository } from '#src/questions/repositories/agent-question-settlement/agent-question-settlement-repository.ts';
import { DrizzleAgentQuestionIntakeRepository } from '#src/questions/repositories/agent-question-intake/agent-question-intake-repository.ts';

/** The Postgres repositories question intake works through, over one test database. */
export class AgentQuestionIntakeWorld {
  readonly items: DrizzleNeedsYouItemRepository;
  readonly questions: AgentQuestionsDatabase['questions'];
  readonly links: DrizzleAgentQuestionLinkRepository;
  readonly intake: DrizzleAgentQuestionIntakeRepository;
  readonly questionItems: DrizzleNeedsYouItemQuestions;
  readonly settlement: DrizzleAgentQuestionSettlementRepository;

  constructor(store: AgentQuestionsDatabase) {
    this.items = new DrizzleNeedsYouItemRepository({
      database: store.database,
    });
    this.questions = store.questions;
    this.links = new DrizzleAgentQuestionLinkRepository({
      database: store.database,
    });
    this.questionItems = new DrizzleNeedsYouItemQuestions({
      database: store.database,
    });
    this.intake = new DrizzleAgentQuestionIntakeRepository({
      database: store.database,
      questions: store.questions,
      items: this.items,
      questionItems: this.questionItems,
    });
    this.settlement = new DrizzleAgentQuestionSettlementRepository({
      database: store.database,
      questions: this.links,
      items: this.items,
      questionItems: this.questionItems,
    });
  }
}
