import { expect } from 'vitest';

import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import {
  AgentQuestionCaseSuite,
  type AgentQuestionRepositorySubject,
} from '#src/questions/__tests__/support/cases/agent-question-case-suite.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Cancelling the open questions of a session that ended. */
export class CancelSessionCases {
  static define(subject: AgentQuestionRepositorySubject): void {
    CancelSessionCases.cancelsOpenQuestionsOfSession(subject);
  }

  private static cancelsOpenQuestionsOfSession(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      "cancels the principal's open questions of that session only",
      subject,
      async (repository) => {
        const inSession = AgentQuestionFixtures.recording();
        const inSubagent = AgentQuestionFixtures.recording({
          agentId: 'reviewer',
        });
        const elsewhere = AgentQuestionFixtures.recording({
          sessionId: 'another-session',
        });
        const otherPrincipal = AgentQuestionFixtures.recording({
          principalId: questionIds.otherMac,
        });
        const answered = AgentQuestionFixtures.recording();
        for (const recording of [
          inSession,
          inSubagent,
          elsewhere,
          otherPrincipal,
          answered,
        ]) {
          await repository().record(recording);
        }
        await repository().answer(
          answered.id,
          AgentQuestionFixtures.answerMessage(answered.id),
          questionIds.ada,
          foundingWorkspaceId,
        );

        const cancelled = await repository().cancelSession(
          questionIds.studioMac,
          'session-cache',
        );

        expect(cancelled.map((question) => question.id).sort()).toEqual(
          [inSession.id, inSubagent.id].sort(),
        );
        expect(
          cancelled.every(
            (question) =>
              question.status === 'cancelled' && question.closedAt !== null,
          ),
        ).toBe(true);
        for (const [recording, status] of [
          [elsewhere, 'open'],
          [otherPrincipal, 'open'],
          [answered, 'answered'],
        ] as const) {
          expect((await repository().find(recording.id))?.status).toBe(status);
        }
      },
    );
  }
}
