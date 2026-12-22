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
    ItemLookupCases.listsOpenQuestionsOfASession(subject);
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

  private static listsOpenQuestionsOfASession(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      "lists a session's open questions by the session that asked them, and no other",
      subject,
      async (repository) => {
        const asked = AgentQuestionFixtures.recording();
        await repository().record(asked);
        const withdrawn = AgentQuestionFixtures.recording({
          sessionId: asked.sessionId,
        });
        await repository().record(withdrawn);
        await repository().close(withdrawn.id, 'withdrawn', 'terminal');
        const elsewhere = AgentQuestionFixtures.recording({
          sessionId: 'another-session',
        });
        await repository().record(elsewhere);

        const listed = await repository().listOpenForSession({
          principalId: asked.principalId,
          sessionId: asked.sessionId,
        });

        expect(listed.map(({ id }) => id)).toEqual([asked.id]);
        expect(
          (
            await repository().listOpenForSession({
              principalId: asked.principalId,
              sessionId: 'another-session',
            })
          ).map(({ id }) => id),
        ).toEqual([elsewhere.id]);
      },
    );
  }
}
