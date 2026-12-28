import { expect, vi } from 'vitest';

import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import {
  AgentQuestionCaseSuite,
  type AgentQuestionRepositorySubject,
} from '#src/questions/__tests__/support/cases/agent-question-case-suite.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Handing answers to the forwarder that reports for the agent. */
export class ClaimCases {
  static define(subject: AgentQuestionRepositorySubject): void {
    ClaimCases.handsOverOwnAnswersOldestFirst(subject);
    ClaimCases.handsOverAtMostOneHundred(subject);
  }

  private static handsOverOwnAnswersOldestFirst(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      "hands over the principal's questions answered in Dash, oldest answer first, without changing them",
      subject,
      async (repository) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        const first = AgentQuestionFixtures.recording();
        const second = AgentQuestionFixtures.recording();
        const terminal = AgentQuestionFixtures.recording();
        const pending = AgentQuestionFixtures.recording();
        const foreign = AgentQuestionFixtures.recording({
          principalId: questionIds.otherMac,
        });
        for (const recording of [first, second, terminal, pending, foreign]) {
          await repository().record(recording);
        }
        vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
        await ClaimCases.answerInDash(repository(), second.id);
        vi.setSystemTime(new Date('2026-12-04T10:05:00Z'));
        await ClaimCases.answerInDash(repository(), first.id);
        await ClaimCases.answerInDash(repository(), foreign.id);
        await repository().close(terminal.id, 'answered', 'terminal');

        const claimed = await repository().claimAnswered(
          questionIds.studioMac,
          foundingWorkspaceId,
        );
        const claimedAgain = await repository().claimAnswered(
          questionIds.studioMac,
          foundingWorkspaceId,
        );

        expect(claimed.map((question) => question.id)).toEqual([
          second.id,
          first.id,
        ]);
        expect(claimedAgain).toEqual(claimed);
        expect(
          claimed.every((question) => question.status === 'answered'),
        ).toBe(true);
      },
    );
  }

  private static handsOverAtMostOneHundred(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'hands over at most one hundred questions',
      subject,
      async (repository) => {
        for (let count = 0; count < 101; count += 1) {
          const recording = AgentQuestionFixtures.recording();
          await repository().record(recording);
          await ClaimCases.answerInDash(repository(), recording.id);
        }

        const claimed = await repository().claimAnswered(
          questionIds.studioMac,
          foundingWorkspaceId,
        );

        expect(claimed).toHaveLength(100);
      },
    );
  }

  private static async answerInDash(
    repository: AgentQuestionRepository,
    id: string,
  ): Promise<void> {
    await repository.answer(
      id,
      AgentQuestionFixtures.answerMessage(id),
      questionIds.ada,
      foundingWorkspaceId,
    );
  }
}
