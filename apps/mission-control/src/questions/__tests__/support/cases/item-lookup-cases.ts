import { expect } from 'vitest';

import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import {
  AgentQuestionCaseSuite,
  type AgentQuestionRepositorySubject,
} from '#src/questions/__tests__/support/cases/agent-question-case-suite.ts';

/** Listing the open questions a Needs you item asks. */
export class ItemLookupCases {
  static define(subject: AgentQuestionRepositorySubject): void {
    ItemLookupCases.listsOpenQuestionsNewestFirst(subject);
    ItemLookupCases.listsNothingForUnlinkedItem(subject);
  }

  private static listsOpenQuestionsNewestFirst(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      "lists the item's open questions newest first and leaves closed ones out",
      subject,
      async (repository) => {
        const needsYouItemId = await subject.needsYouItemId();
        const closed = AgentQuestionFixtures.recording({ needsYouItemId });
        await repository().record(closed);
        await repository().close(closed.id, 'withdrawn', 'terminal');

        expect(
          await repository().listOpenForNeedsYouItem(needsYouItemId),
        ).toEqual([]);

        const older = AgentQuestionFixtures.recording({ needsYouItemId });
        await repository().record(older);
        const newer = AgentQuestionFixtures.recording({ needsYouItemId });
        await repository().record(newer);

        expect(
          (await repository().listOpenForNeedsYouItem(needsYouItemId)).map(
            ({ id }) => id,
          ),
        ).toEqual([newer.id, older.id]);
      },
    );
  }

  private static listsNothingForUnlinkedItem(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'lists nothing for an item no question is linked to',
      subject,
      async (repository) => {
        expect(
          await repository().listOpenForNeedsYouItem(
            await subject.needsYouItemId(),
          ),
        ).toEqual([]);
      },
    );
  }
}
