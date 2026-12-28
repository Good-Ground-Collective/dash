import { expect } from 'vitest';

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

/** A question its agent withdrew and the owner then answered in the terminal. */
export class AnswerAfterWithdrawalCases {
  static define(subject: AgentQuestionRepositorySubject): void {
    AnswerAfterWithdrawalCases.answersQuestionWithdrawnFor('agent', subject);
    AnswerAfterWithdrawalCases.answersQuestionWithdrawnFor('away-off', subject);
    AnswerAfterWithdrawalCases.leavesOtherClosedQuestionsAlone(subject);
  }

  private static answersQuestionWithdrawnFor(
    reason: 'agent' | 'away-off',
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      reason === 'agent'
        ? 'answers a question withdrawn by the agent'
        : 'answers a question withdrawn because away was switched off',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);
        await repository().close(
          recording.id,
          'withdrawn',
          'terminal',
          AgentQuestionFixtures.terminalMessage(recording.id, {
            outcome: 'withdrawn',
            reason,
          }),
        );
        const answer = AnswerAfterWithdrawalCases.terminalChoice(recording.id);

        const first = await repository().answerWithdrawn(recording.id, answer);
        const second = await repository().answerWithdrawn(recording.id, answer);

        expect(first).toMatchObject({
          kind: 'changed',
          question: { status: 'answered', answeredIn: 'terminal', answer },
        });
        expect(
          first.kind === 'changed' && first.question.answeredAt,
        ).toBeInstanceOf(Date);
        expect(second).toMatchObject({
          kind: 'not_open',
          question: { status: 'answered' },
        });
        expect(
          await repository().claimAnswered(
            questionIds.studioMac,
            foundingWorkspaceId,
          ),
        ).toEqual([]);
      },
    );
  }

  private static leavesOtherClosedQuestionsAlone(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'leaves a cancelled, refused or answered question alone',
      subject,
      async (repository) => {
        const cancelled = AgentQuestionFixtures.recording();
        const refused = AgentQuestionFixtures.recording();
        const inDash = AgentQuestionFixtures.recording();
        const inTerminal = AgentQuestionFixtures.recording();
        const open = AgentQuestionFixtures.recording();
        const all = [cancelled, refused, inDash, inTerminal, open];
        for (const recording of all) {
          await repository().record(recording);
        }
        await AnswerAfterWithdrawalCases.unanswered(
          repository(),
          cancelled.id,
          'cancelled',
        );
        await AnswerAfterWithdrawalCases.unanswered(
          repository(),
          refused.id,
          'withdrawn',
        );
        await repository().answer(
          inDash.id,
          AgentQuestionFixtures.answerMessage(inDash.id),
          questionIds.ada,
          foundingWorkspaceId,
        );
        await repository().close(inTerminal.id, 'answered', 'terminal');

        const results = await Promise.all(
          all.map(({ id }) =>
            repository().answerWithdrawn(
              id,
              AnswerAfterWithdrawalCases.terminalChoice(id),
            ),
          ),
        );

        expect(results.map(({ kind }) => kind)).toEqual(
          Array.from({ length: 5 }, () => 'not_open'),
        );
        expect(
          await Promise.all(
            all.map(async ({ id }) => (await repository().find(id))?.status),
          ),
        ).toEqual(['cancelled', 'withdrawn', 'answered', 'answered', 'open']);
        expect(await repository().find(inDash.id)).toMatchObject({
          answeredIn: 'dash',
        });
      },
    );
  }

  private static terminalChoice(questionId: string) {
    return AgentQuestionFixtures.terminalMessage(questionId, {
      answers: [
        {
          question: 'Which approach should the widget cache use?',
          selected: ['On disk'],
        },
      ],
    });
  }

  private static unanswered(
    repository: AgentQuestionRepository,
    id: string,
    outcome: 'cancelled' | 'withdrawn',
  ) {
    return repository.closeUnanswered({
      id,
      outcome,
      workspaceId: foundingWorkspaceId,
    });
  }
}
