import { z } from 'zod';

import type { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';

const inMemoryNeedsYouItemQuestionsPropsSchema = z.object({
  items: z.custom<InMemoryNeedsYouItems>(),
});

/** Finds open question items among the in-memory Needs you items. */
export class InMemoryNeedsYouItemQuestions implements NeedsYouItemQuestions {
  private readonly items: InMemoryNeedsYouItems;

  constructor(props: z.input<typeof inMemoryNeedsYouItemQuestionsPropsSchema>) {
    this.items = inMemoryNeedsYouItemQuestionsPropsSchema.parse(props).items;
  }

  async findOpen(props: {
    reportedBy: string;
    sessionId: string;
    agentId: string | null;
  }): Promise<AgentNeedsYouItem | null> {
    const found = this.items.items
      .filter((item): item is AgentNeedsYouItem => item.kind === 'needs_input')
      .find(
        (item) =>
          item.resolvedAt === null &&
          item.reportedBy === props.reportedBy &&
          item.sessionId === props.sessionId &&
          item.agentId === props.agentId,
      );
    return found ?? null;
  }

  async lockOpenOfSession(props: {
    reportedBy: string;
    sessionId: string;
  }): Promise<AgentNeedsYouItem[]> {
    return this.items.items.filter(
      (item): item is AgentNeedsYouItem =>
        item.kind === 'needs_input' &&
        item.resolvedAt === null &&
        item.reportedBy === props.reportedBy &&
        item.sessionId === props.sessionId,
    );
  }

  async lockItem(props: { id: string }): Promise<AgentNeedsYouItem | null> {
    return (
      this.items.items
        .filter(
          (item): item is AgentNeedsYouItem => item.kind === 'needs_input',
        )
        .find((item) => item.id === props.id) ?? null
    );
  }
}
