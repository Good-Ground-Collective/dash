import { expect } from 'vitest';

import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import {
  AgentQuestionCaseSuite,
  type AgentQuestionRepositorySubject,
} from '#src/questions/__tests__/support/cases/agent-question-case-suite.ts';
import { agentQuestionSessionListLimit } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Listing the open questions a Needs you item asks. */
export class ItemLookupCases {
  static define(subject: AgentQuestionRepositorySubject): void {
    ItemLookupCases.listsOpenQuestionsNewestFirst(subject);
    ItemLookupCases.listsNothingForUnlinkedItem(subject);
    ItemLookupCases.listsOpenQuestionsOfASession(subject);
    ItemLookupCases.listsEveryQuestionOfASession(subject);
    ItemLookupCases.keepsTheNewestQuestionsOfASession(subject);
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
          await repository().listOpenForNeedsYouItem(
            needsYouItemId,
            foundingWorkspaceId,
          ),
        ).toEqual([]);

        const older = AgentQuestionFixtures.recording({ needsYouItemId });
        await repository().record(older);
        const newer = AgentQuestionFixtures.recording({ needsYouItemId });
        await repository().record(newer);

        expect(
          (
            await repository().listOpenForNeedsYouItem(
              needsYouItemId,
              foundingWorkspaceId,
            )
          ).map(({ id }) => id),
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
            foundingWorkspaceId,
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
          workspaceId: foundingWorkspaceId,
          principalId: asked.principalId,
          sessionId: asked.sessionId,
        });

        expect(listed.map(({ id }) => id)).toEqual([asked.id]);
        expect(
          (
            await repository().listOpenForSession({
              workspaceId: foundingWorkspaceId,
              principalId: asked.principalId,
              sessionId: 'another-session',
            })
          ).map(({ id }) => id),
        ).toEqual([elsewhere.id]);
      },
    );
  }

  private static listsEveryQuestionOfASession(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      "lists all of a session's questions, open and closed, oldest first",
      subject,
      async (repository) => {
        const closed = AgentQuestionFixtures.recording();
        await repository().record(closed);
        await repository().close(closed.id, 'withdrawn', 'terminal');
        const open = AgentQuestionFixtures.recording({
          sessionId: closed.sessionId,
        });
        await repository().record(open);
        await repository().record(
          AgentQuestionFixtures.recording({ sessionId: 'another-session' }),
        );

        const listed = await repository().listForSession({
          workspaceId: foundingWorkspaceId,
          principalId: closed.principalId,
          sessionId: closed.sessionId,
        });

        expect(listed.map(({ id, status }) => ({ id, status }))).toEqual([
          { id: closed.id, status: 'withdrawn' },
          { id: open.id, status: 'open' },
        ]);
      },
    );
  }

  private static keepsTheNewestQuestionsOfASession(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      "keeps a session's newest questions past the limit, oldest first",
      subject,
      async (repository) => {
        const asked = Array.from(
          { length: agentQuestionSessionListLimit + 1 },
          () => AgentQuestionFixtures.recording(),
        );
        for (const question of asked) await repository().record(question);

        const listed = await repository().listForSession({
          workspaceId: foundingWorkspaceId,
          principalId: questionIds.studioMac,
          sessionId: AgentQuestionFixtures.SESSION,
        });

        expect(listed).toHaveLength(agentQuestionSessionListLimit);
        expect(listed.map(({ id }) => id)).toEqual(
          asked.slice(1).map(({ id }) => id),
        );
      },
    );
  }
}
