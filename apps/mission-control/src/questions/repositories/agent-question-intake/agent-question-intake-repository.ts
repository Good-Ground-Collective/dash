import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import type { NeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { AgentQuestionIntakeResult } from '#src/questions/contracts/agent-question-intake-result.ts';
import type { AgentQuestionReleaseResult } from '#src/questions/contracts/agent-question-release-result.ts';
import { AgentQuestionLinking } from '#src/questions/repositories/agent-question-intake/agent-question-linking.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

const drizzleAgentQuestionIntakePropsSchema = z.object({
  database: z.custom<Database>(),
  questions: z.custom<AgentQuestionRepository>(),
  items: z.custom<NeedsYouItemRepository>(),
  questionItems: z.custom<NeedsYouItemQuestions>(),
});

export interface AgentQuestionIntakeRepository {
  /** Takes in a question the principal's agent asked: stores it, and when it is new, links it to the session's open `needs_input` Needs you item or opens one, all in one transaction so a question never exists without the item that asks for it. An item it opens belongs to `workspaceId`, the principal's workspace. With `hold` it stores the question and links no item, so the person doesn't see it until `release`. Taking in an id already stored changes nothing. */
  intake(props: {
    principalId: string;
    workspaceId: string;
    message: AgentQuestion;
    hold?: boolean | undefined;
  }): Promise<AgentQuestionIntakeResult>;
  /** Links the principal's held question to the Needs you item that asks the person, in one transaction. An item it opens belongs to the principal's workspace. */
  release(props: {
    principalId: string;
    questionId: string;
  }): Promise<AgentQuestionReleaseResult>;
}

export class DrizzleAgentQuestionIntakeRepository implements AgentQuestionIntakeRepository {
  private readonly database: Database;
  private readonly questions: AgentQuestionRepository;
  private readonly items: NeedsYouItemRepository;
  private readonly questionItems: NeedsYouItemQuestions;

  constructor(props: z.input<typeof drizzleAgentQuestionIntakePropsSchema>) {
    const parsed = drizzleAgentQuestionIntakePropsSchema.parse(props);
    this.database = parsed.database;
    this.questions = parsed.questions;
    this.items = parsed.items;
    this.questionItems = parsed.questionItems;
  }

  async intake(props: {
    principalId: string;
    workspaceId: string;
    message: AgentQuestion;
    hold?: boolean | undefined;
  }): Promise<AgentQuestionIntakeResult> {
    return this.database.inWorkspace(props.workspaceId, (transaction) =>
      AgentQuestionLinking.link({
        questions: this.questions,
        items: this.items,
        questionItems: this.questionItems,
        transaction,
        ...props,
      }),
    );
  }

  async release(props: {
    principalId: string;
    questionId: string;
  }): Promise<AgentQuestionReleaseResult> {
    const [profile] = await this.database.system
      .select({ workspaceId: serviceProfileTable.workspaceId })
      .from(serviceProfileTable)
      .where(eq(serviceProfileTable.principalId, props.principalId));
    if (profile === undefined) {
      return { kind: 'not_held' };
    }

    return this.database.inWorkspace(profile.workspaceId, (transaction) =>
      AgentQuestionLinking.release({
        questions: this.questions,
        items: this.items,
        questionItems: this.questionItems,
        transaction,
        ...props,
        workspaceId: profile.workspaceId,
      }),
    );
  }
}
