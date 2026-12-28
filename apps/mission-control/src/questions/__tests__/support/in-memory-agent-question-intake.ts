import { inMemoryExecutor } from '#src/platform/__tests__/support/in-memory-executor.ts';
import type { AgentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import type { AgentQuestionIntakeResult } from '#src/questions/contracts/agent-question-intake-result.ts';
import type { AgentQuestionReleaseResult } from '#src/questions/contracts/agent-question-release-result.ts';
import type { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import type { AgentQuestionIntakeRepository } from '#src/questions/repositories/agent-question-intake/agent-question-intake-repository.ts';
import { InMemoryNeedsYouItemQuestions } from '#src/questions/__tests__/support/in-memory-needs-you-item-questions.ts';
import { AgentQuestionLinking } from '#src/questions/repositories/agent-question-intake/agent-question-linking.ts';

const inMemoryAgentQuestionIntakePropsSchema = z.object({
  questions: z.custom<InMemoryAgentQuestions>(),
  items: z.custom<InMemoryNeedsYouItems>(),
});

/** Question intake over in-memory records, which need no transaction. */
export class InMemoryAgentQuestionIntake implements AgentQuestionIntakeRepository {
  private readonly questions: InMemoryAgentQuestions;
  private readonly items: InMemoryNeedsYouItems;
  /** The workspace each question was taken in for, which is its principal's. */
  private readonly workspaceIds = new Map<string, string>();

  constructor(props: z.input<typeof inMemoryAgentQuestionIntakePropsSchema>) {
    const parsed = inMemoryAgentQuestionIntakePropsSchema.parse(props);
    this.questions = parsed.questions;
    this.items = parsed.items;
  }

  async intake(props: {
    principalId: string;
    workspaceId: string;
    message: AgentQuestion;
    hold?: boolean | undefined;
  }): Promise<AgentQuestionIntakeResult> {
    this.workspaceIds.set(props.message.id, props.workspaceId);
    return AgentQuestionLinking.link({
      questions: this.questions,
      items: this.items,
      questionItems: new InMemoryNeedsYouItemQuestions({ items: this.items }),
      ...props,
      transaction: inMemoryExecutor,
    });
  }

  async release(props: {
    principalId: string;
    questionId: string;
  }): Promise<AgentQuestionReleaseResult> {
    const workspaceId = this.workspaceIds.get(props.questionId);
    if (workspaceId === undefined) {
      return { kind: 'not_held' };
    }
    return AgentQuestionLinking.release({
      workspaceId,
      questions: this.questions,
      items: this.items,
      questionItems: new InMemoryNeedsYouItemQuestions({ items: this.items }),
      ...props,
      transaction: inMemoryExecutor,
    });
  }
}
