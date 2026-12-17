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

/** Recording and finding questions. */
export class RecordCases {
  static define(subject: AgentQuestionRepositorySubject): void {
    RecordCases.storesOpenQuestion(subject);
    RecordCases.storesPermissionAskWhole(subject);
    RecordCases.storesEpicLinksToAndKeepDecision(subject);
    RecordCases.answersStoredQuestionOnRepeat(subject);
    RecordCases.refusesOtherPrincipalsQuestion(subject);
    RecordCases.findsQuestionById(subject);
    RecordCases.findsQuestionOnlyForAsker(subject);
  }

  private static storesOpenQuestion(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'stores an open question with its whole message',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording({
          agentId: 'reviewer',
          needsYouItemId: await subject.needsYouItemId(),
        });

        const result = await repository().record(recording);

        expect(result.kind).toBe('recorded');
        expect(await repository().find(recording.id)).toMatchObject({
          id: recording.id,
          principalId: questionIds.studioMac,
          sessionId: 'session-cache',
          agentId: 'reviewer',
          needsYouItemId: recording.needsYouItemId,
          message: recording.message,
          status: 'open',
          answer: null,
          answeredIn: null,
          answeredByUserId: null,
          answeredAt: null,
          deliveredAt: null,
          closedAt: null,
        });
      },
    );
  }

  private static storesPermissionAskWhole(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'stores a permission ask with its command verbatim and its expiry',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording({
          permission: true,
          needsYouItemId: await subject.needsYouItemId(),
        });

        await repository().record(recording);

        const stored = await repository().find(recording.id);
        expect(stored?.message).toEqual(recording.message);
        expect(stored?.message.payload.permission).toMatchObject({
          tool: 'Bash',
          command: 'pnpm test\n  --filter web',
          cwd: '/work/dash',
        });
      },
    );
  }

  private static storesEpicLinksToAndKeepDecision(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'stores the epic and initiative links, `to` and `keepDecision` of a 1.3 question',
      subject,
      async (repository) => {
        const recording = {
          ...AgentQuestionFixtures.recording(),
          message: AgentQuestionFixtures.messageWithLinksAndKeepDecision(),
        };
        await repository().record(recording);

        const stored = await repository().find(recording.id);

        expect(stored?.message).toEqual(recording.message);
        expect(stored?.message.payload).toMatchObject({
          to: 'owner',
          links: { epic: 'acme/widgets#978', initiative: 'acme/widgets#900' },
          questions: [{ keepDecision: true }],
        });
      },
    );
  }

  private static answersStoredQuestionOnRepeat(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'answers the stored question when the same id is recorded again',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);

        const again = await repository().record({
          ...recording,
          sessionId: 'another-session',
        });

        expect(again).toMatchObject({
          kind: 'existing',
          question: { id: recording.id, sessionId: 'session-cache' },
        });
      },
    );
  }

  private static refusesOtherPrincipalsQuestion(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      "does not hand back another principal's question",
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);

        const result = await repository().record({
          ...recording,
          principalId: questionIds.otherMac,
        });

        expect(result).toEqual({ kind: 'held_by_other_principal' });
      },
    );
  }

  private static findsQuestionById(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'finds a question by id and answers null for an unknown one',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);

        expect((await repository().find(recording.id))?.id).toBe(recording.id);
        expect(await repository().find(randomUUID())).toBeNull();
      },
    );
  }

  private static findsQuestionOnlyForAsker(
    subject: AgentQuestionRepositorySubject,
  ): void {
    AgentQuestionCaseSuite.case(
      'finds a question only for the principal that asked it',
      subject,
      async (repository) => {
        const recording = AgentQuestionFixtures.recording();
        await repository().record(recording);

        const asker = await repository().findForPrincipal(
          recording.id,
          questionIds.studioMac,
        );
        const stranger = await repository().findForPrincipal(
          recording.id,
          questionIds.otherMac,
        );

        expect(asker?.id).toBe(recording.id);
        expect(stranger).toBeNull();
      },
    );
  }
}
