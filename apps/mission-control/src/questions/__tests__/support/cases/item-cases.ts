import { expect } from 'vitest';

import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import {
  AgentQuestionCaseSuite,
  type AgentQuestionRepositorySubject,
} from '#src/questions/__tests__/support/cases/agent-question-case-suite.ts';

/** Whether a Needs you item still has a question waiting on it. */
export class ItemCases {
  static define(subject: AgentQuestionRepositorySubject): void {
    ItemCases.seesOpenQuestionsLinkedToItem(subject);
  }

  private static seesOpenQuestionsLinkedToItem(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'sees an item as asked only while a question linked to it is open',
      subject,
      async (repository) => {
        const needsYouItemId = await subject.needsYouItemId();
        const first = AgentQuestionFixtures.recording({ needsYouItemId });
        const second = AgentQuestionFixtures.recording({ needsYouItemId });
        await repository().record(first);
        await repository().record(second);
        expect(await repository().hasOpenForItem(needsYouItemId)).toBe(true);

        await repository().close(first.id, 'withdrawn', 'terminal');
        expect(await repository().hasOpenForItem(needsYouItemId)).toBe(true);

        await repository().close(second.id, 'cancelled', null);
        expect(await repository().hasOpenForItem(needsYouItemId)).toBe(false);
      },
    );
  }
}
