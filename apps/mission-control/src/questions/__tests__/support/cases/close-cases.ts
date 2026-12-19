import { randomUUID } from 'node:crypto';

import { expect } from 'vitest';

import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import {
  AgentQuestionCaseSuite,
  type AgentQuestionRepositorySubject,
} from '#src/questions/__tests__/support/cases/agent-question-case-suite.ts';

/** Ending an open question without an answer from Dash. */
export class CloseCases {
  static define(subject: AgentQuestionRepositorySubject): void {
    CloseCases.closesTerminalAnswerWithoutDelivery(subject);
    CloseCases.keepsAgentsWithdrawalReason(subject);
    CloseCases.closesQuestionAsCancelled(subject);
    CloseCases.closesQuestionAsWithdrawnByDash(subject);
    CloseCases.leavesDashAnswerAlone(subject);
    CloseCases.reportsUnknownQuestion(subject);
    CloseCases.rejectsForbiddenPairsAtCompileTime(subject);
    CloseCases.answersQuestionWithdrawnFor('agent', subject);
    CloseCases.answersQuestionWithdrawnFor('away-off', subject);
    CloseCases.leavesOtherClosedQuestionsAlone(subject);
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
        const answer = CloseCases.terminalChoice(recording.id);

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
        expect(await repository().claimAnswered(questionIds.studioMac)).toEqual(
          [],
        );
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
        const answeredInDash = AgentQuestionFixtures.recording();
        const answeredInTerminal = AgentQuestionFixtures.recording();
        const open = AgentQuestionFixtures.recording();
        for (const recording of [
          cancelled,
          refused,
          answeredInDash,
          answeredInTerminal,
          open,
        ]) {
          await repository().record(recording);
        }
        await repository().close(cancelled.id, 'cancelled', null);
        await repository().close(refused.id, 'withdrawn', null);
        await repository().answer(
          answeredInDash.id,
          AgentQuestionFixtures.answerMessage(answeredInDash.id),
          questionIds.ada,
        );
        await repository().close(answeredInTerminal.id, 'answered', 'terminal');

        const results = await Promise.all(
          [cancelled, refused, answeredInDash, answeredInTerminal, open].map(
            ({ id }) =>
              repository().answerWithdrawn(id, CloseCases.terminalChoice(id)),
          ),
        );

        expect(results.map(({ kind }) => kind)).toEqual(
          Array.from({ length: 5 }, () => 'not_open'),
        );
        expect(
          await Promise.all(
            [cancelled, refused, answeredInDash, answeredInTerminal, open].map(
              async ({ id }) => (await repository().find(id))?.status,
            ),
          ),
        ).toEqual(['cancelled', 'withdrawn', 'answered', 'answered', 'open']);
        expect(await repository().find(answeredInDash.id)).toMatchObject({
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

  private static closesTerminalAnswerWithoutDelivery(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'closes a question answered in the terminal, never to be delivered',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);

        const result = await repository().close(
          recording.id,
          'answered',
          'terminal',
        );
        const delivery = await repository().markDelivered(
          questionIds.studioMac,
          [recording.id],
        );

        expect(result).toMatchObject({
          kind: 'changed',
          question: { status: 'answered', answeredIn: 'terminal' },
        });
        expect(
          result.kind === 'changed' && result.question.closedAt,
        ).toBeInstanceOf(Date);
        expect(await repository().claimAnswered(questionIds.studioMac)).toEqual(
          [],
        );
        expect(delivery).toEqual({
          delivered: [],
          ignoredIds: [recording.id],
        });
      },
    );
  }

  private static keepsAgentsWithdrawalReason(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      "keeps the agent's own withdrawal so its reason can be read back",
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);
        const withdrawal = AgentQuestionFixtures.answerMessage(recording.id, {
          outcome: 'withdrawn',
          answeredIn: 'terminal',
          answers: [],
          reason: 'away-off',
        });

        const result = await repository().close(
          recording.id,
          'withdrawn',
          'terminal',
          withdrawal,
        );

        expect(result).toMatchObject({
          kind: 'changed',
          question: {
            status: 'withdrawn',
            answeredIn: 'terminal',
            answer: withdrawal,
            answeredAt: null,
          },
        });
      },
    );
  }

  private static closesQuestionAsWithdrawnByDash(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'closes an open question as withdrawn by Dash, answered nowhere',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);

        const result = await repository().close(
          recording.id,
          'withdrawn',
          null,
        );

        expect(result).toMatchObject({
          kind: 'changed',
          question: { status: 'withdrawn', answeredIn: null, answer: null },
        });
      },
    );
  }

  private static closesQuestionAsCancelled(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'closes an open question as cancelled',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);

        const result = await repository().close(
          recording.id,
          'cancelled',
          null,
        );

        expect(result).toMatchObject({
          kind: 'changed',
          question: { status: 'cancelled', answeredIn: null },
        });
      },
    );
  }

  private static leavesDashAnswerAlone(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'leaves a question answered in Dash as it is and reports it',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);
        const answer = AgentQuestionFixtures.answerMessage(recording.id);
        await repository().answer(recording.id, answer, questionIds.ada);

        const result = await repository().close(
          recording.id,
          'withdrawn',
          'terminal',
        );

        expect(result).toMatchObject({
          kind: 'not_open',
          question: { status: 'answered', answeredIn: 'dash', answer },
        });
        expect(await repository().find(recording.id)).toMatchObject({
          status: 'answered',
          answeredIn: 'dash',
        });
      },
    );
  }

  private static reportsUnknownQuestion(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'reports an unknown question',
      subject,
      async (repository) => {
        const result = await repository().close(
          randomUUID(),
          'cancelled',
          null,
        );

        expect(result).toEqual({ kind: 'not_found' });
      },
    );
  }

  private static rejectsForbiddenPairsAtCompileTime(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'cannot close a question into an outcome and place the lifecycle forbids',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);

        const forbidden = async (): Promise<void> => {
          // @ts-expect-error a Dash answer goes through `answer`, never `close`
          await repository().close(recording.id, 'answered', 'dash');
          // @ts-expect-error an answer is always given somewhere
          await repository().close(recording.id, 'answered', null);
          // @ts-expect-error a cancelled question was answered nowhere
          await repository().close(recording.id, 'cancelled', 'terminal');
        };

        expect(forbidden).toBeTypeOf('function');
        expect(await repository().find(recording.id)).toMatchObject({
          status: 'open',
        });
      },
    );
  }
}
