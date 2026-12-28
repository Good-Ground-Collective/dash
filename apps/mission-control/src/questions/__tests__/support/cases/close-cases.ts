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
import { AnswerAfterWithdrawalCases } from '#src/questions/__tests__/support/cases/answer-after-withdrawal-cases.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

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
    AnswerAfterWithdrawalCases.define(subject);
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
          foundingWorkspaceId,
        );

        expect(result).toMatchObject({
          kind: 'changed',
          question: { status: 'answered', answeredIn: 'terminal' },
        });
        expect(
          result.kind === 'changed' && result.question.closedAt,
        ).toBeInstanceOf(Date);
        expect(
          await repository().claimAnswered(
            questionIds.studioMac,
            foundingWorkspaceId,
          ),
        ).toEqual([]);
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

        const result = await CloseCases.unanswered(
          repository(),
          recording.id,
          'withdrawn',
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

        const result = await CloseCases.unanswered(
          repository(),
          recording.id,
          'cancelled',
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
        await repository().answer(
          recording.id,
          answer,
          questionIds.ada,
          foundingWorkspaceId,
        );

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
        const result = await CloseCases.unanswered(
          repository(),
          randomUUID(),
          'cancelled',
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
