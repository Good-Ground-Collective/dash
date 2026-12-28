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
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Answering a question in Dash. */
export class AnswerCases {
  static define(subject: AgentQuestionRepositorySubject): void {
    AnswerCases.recordsAnswerGivenInDash(subject);
    AnswerCases.recordsDecisionOnPermissionAsk(subject);
    AnswerCases.keepsFirstAnswerOverSecond(subject);
    AnswerCases.reportsClosedOrUnknownQuestion(subject);
  }

  private static recordsAnswerGivenInDash(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'records an answer given in Dash by a person',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);
        const answer = AgentQuestionFixtures.answerMessage(recording.id);

        const result = await repository().answer(
          recording.id,
          answer,
          questionIds.grace,
          foundingWorkspaceId,
        );

        expect(result).toMatchObject({
          kind: 'changed',
          question: {
            status: 'answered',
            answer,
            answeredIn: 'dash',
            answeredByUserId: questionIds.grace,
            deliveredAt: null,
            closedAt: null,
          },
        });
        expect(
          result.kind === 'changed' && result.question.answeredAt,
        ).toBeInstanceOf(Date);
      },
    );
  }

  private static recordsDecisionOnPermissionAsk(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'records the decision on a permission ask beside the answers older readers see',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording({ permission: true });
        await repository().record(recording);
        const answer = AgentQuestionFixtures.answerMessage(recording.id, {
          answers: [
            {
              question: 'Allow Bash to run this command?',
              selected: ['Deny'],
              other: 'Use the dev database.',
            },
          ],
          decision: { behavior: 'deny', note: 'Use the dev database.' },
        });

        await repository().answer(
          recording.id,
          answer,
          questionIds.grace,
          foundingWorkspaceId,
        );

        expect(await repository().find(recording.id)).toMatchObject({
          status: 'answered',
          answer: {
            payload: {
              decision: { behavior: 'deny', note: 'Use the dev database.' },
              answers: [{ selected: ['Deny'] }],
            },
          },
        });
      },
    );
  }

  private static keepsFirstAnswerOverSecond(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'keeps the first answer and reports the current state to a second',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);
        const first = AgentQuestionFixtures.answerMessage(recording.id);
        await repository().answer(
          recording.id,
          first,
          questionIds.ada,
          foundingWorkspaceId,
        );

        const second = await repository().answer(
          recording.id,
          AgentQuestionFixtures.answerMessage(recording.id, {
            answers: [{ question: 'Cache', selected: ['On disk'] }],
          }),
          questionIds.grace,
          foundingWorkspaceId,
        );

        expect(second).toMatchObject({
          kind: 'not_open',
          question: {
            status: 'answered',
            answer: first,
            answeredByUserId: questionIds.ada,
          },
        });
      },
    );
  }

  private static reportsClosedOrUnknownQuestion(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'reports a question that is closed or unknown',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);
        await repository().close(recording.id, 'withdrawn', 'terminal');

        const closed = await repository().answer(
          recording.id,
          AgentQuestionFixtures.answerMessage(recording.id),
          questionIds.ada,
          foundingWorkspaceId,
        );
        const unknown = await repository().answer(
          randomUUID(),
          AgentQuestionFixtures.answerMessage(recording.id),
          questionIds.ada,
          foundingWorkspaceId,
        );

        expect(closed).toMatchObject({
          kind: 'not_open',
          question: { status: 'withdrawn' },
        });
        expect(unknown).toEqual({ kind: 'not_found' });
      },
    );
  }
}
