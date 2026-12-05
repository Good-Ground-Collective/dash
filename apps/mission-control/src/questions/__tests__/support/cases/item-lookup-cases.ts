import { expect } from 'vitest';

import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import {
  AgentQuestionCaseSuite,
  type AgentQuestionRepositorySubject,
} from '#src/questions/__tests__/support/cases/agent-question-case-suite.ts';

/** Finding the question a Needs you item asks. */
export class ItemLookupCases {
  static define(subject: AgentQuestionRepositorySubject): void {
    ItemLookupCases.prefersOpenQuestion(subject);
    ItemLookupCases.findsNothingForUnlinkedItem(subject);
  }

  private static prefersOpenQuestion(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      "finds the item's open question, else its newest linked one",
      subject,
      async (repository) => {
        const needsYouItemId = await subject.needsYouItemId();
        const closed = AgentQuestionFixtures.recording({ needsYouItemId });
        await repository().record(closed);
        await repository().close(closed.id, 'withdrawn', 'terminal');

        expect(
          (await repository().findForNeedsYouItem(needsYouItemId))?.id,
        ).toBe(closed.id);

        const open = AgentQuestionFixtures.recording({ needsYouItemId });
        await repository().record(open);

        expect(
          (await repository().findForNeedsYouItem(needsYouItemId))?.id,
        ).toBe(open.id);
      },
    );
  }

  private static findsNothingForUnlinkedItem(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'finds nothing for an item no question is linked to',
      subject,
      async (repository) => {
        expect(
          await repository().findForNeedsYouItem(
            await subject.needsYouItemId(),
          ),
        ).toBeNull();
      },
    );
  }
}
