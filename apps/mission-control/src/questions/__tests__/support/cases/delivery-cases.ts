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

/** Acknowledging answers the forwarder passed to the agent. */
export class DeliveryCases {
  static define(subject: AgentQuestionRepositorySubject): void {
    DeliveryCases.deliversOnlyOwnAnswered(subject);
    DeliveryCases.ignoresAlreadyDelivered(subject);
    DeliveryCases.deliversNothingForNoIds(subject);
  }

  private static deliversOnlyOwnAnswered(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      "delivers only the principal's answered questions and reports the rest as ignored",
      subject,
      async (repository) => {
        const answered = AgentQuestionFixtures.recording();
        const open = AgentQuestionFixtures.recording();
        const foreign = AgentQuestionFixtures.recording({
          principalId: questionIds.otherMac,
        });
        const unknown = randomUUID();
        for (const recording of [answered, open, foreign]) {
          await repository().record(recording);
        }
        for (const recording of [answered, foreign]) {
          await repository().answer(
            recording.id,
            AgentQuestionFixtures.answerMessage(recording.id),
            questionIds.ada,
            foundingWorkspaceId,
          );
        }

        const result = await repository().markDelivered(
          questionIds.studioMac,
          [answered.id, open.id, foreign.id, unknown],
          foundingWorkspaceId,
        );

        expect(result.delivered.map((question) => question.id)).toEqual([
          answered.id,
        ]);
        expect(result.ignoredIds.sort()).toEqual(
          [open.id, foreign.id, unknown].sort(),
        );
        for (const [recording, status] of [
          [answered, 'delivered'],
          [open, 'open'],
          [foreign, 'answered'],
        ] as const) {
          expect((await repository().find(recording.id))?.status).toBe(status);
        }
        expect(
          await repository().claimAnswered(
            questionIds.studioMac,
            foundingWorkspaceId,
          ),
        ).toEqual([]);
      },
    );
  }

  private static ignoresAlreadyDelivered(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'ignores a question that was already delivered',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);
        await repository().answer(
          recording.id,
          AgentQuestionFixtures.answerMessage(recording.id),
          questionIds.ada,
          foundingWorkspaceId,
        );
        await repository().markDelivered(
          questionIds.studioMac,
          [recording.id],
          foundingWorkspaceId,
        );

        const again = await repository().markDelivered(
          questionIds.studioMac,
          [recording.id],
          foundingWorkspaceId,
        );

        const stored = await repository().find(recording.id);
        expect(again).toEqual({ delivered: [], ignoredIds: [recording.id] });
        expect(stored?.deliveredAt).toBeInstanceOf(Date);
        expect(stored?.closedAt).toBeInstanceOf(Date);
      },
    );
  }

  private static deliversNothingForNoIds(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'delivers nothing for no ids',
      subject,
      async (repository) => {
        const result = await repository().markDelivered(
          questionIds.studioMac,
          [],
          foundingWorkspaceId,
        );

        expect(result).toEqual({ delivered: [], ignoredIds: [] });
      },
    );
  }
}
