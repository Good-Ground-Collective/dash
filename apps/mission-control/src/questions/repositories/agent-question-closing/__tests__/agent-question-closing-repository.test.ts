import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { DrizzleNeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import type { MailboxAnswer } from '#src/questions/contracts/mailbox-batch.ts';
import { DrizzleAgentQuestionClosingRepository } from '#src/questions/repositories/agent-question-closing/agent-question-closing-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_question_closing',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

/** The closing repository over the test database, emptied. */
class ClosingWorld {
  readonly database: AgentQuestionsDatabase;
  readonly closing: DrizzleAgentQuestionClosingRepository;

  private constructor(props: {
    database: AgentQuestionsDatabase;
    closing: DrizzleAgentQuestionClosingRepository;
  }) {
    this.database = props.database;
    this.closing = props.closing;
  }

  /** A terminal `agent.answer` for the question. */
  static answer(
    questionId: string,
    changes: {
      outcome: 'answered' | 'withdrawn';
      reason?: 'away-off' | 'agent';
    },
  ): MailboxAnswer {
    const message = AgentQuestionFixtures.terminalMessage(questionId);
    return {
      ...message,
      payload: { ...message.payload, ...changes, answeredIn: 'terminal' },
    };
  }

  static async open(): Promise<ClosingWorld> {
    const database = AgentQuestionsDatabase.required(store);
    await database.reset();
    return new ClosingWorld({
      database,
      closing: new DrizzleAgentQuestionClosingRepository({
        database: database.database,
        questions: database.questions,
        links: database.links,
        items: new DrizzleNeedsYouItemRepository({
          database: database.database,
        }),
        questionItems: new DrizzleNeedsYouItemQuestions(),
      }),
    });
  }
}

describe.skipIf(databaseUrl === null)('Postgres terminal close', () => {
  it('closes the question and resolves its Needs you item together', async () => {
    const world = await ClosingWorld.open();
    const needsYouItemId = await world.database.needsYouItemId();
    const recording = AgentQuestionFixtures.recording({ needsYouItemId });
    await world.database.questions.record(recording);

    const result = await world.closing.closeFromTerminal({
      workspaceId: foundingWorkspaceId,
      principalId: questionIds.studioMac,
      answer: ClosingWorld.answer(recording.id, {
        outcome: 'withdrawn',
        reason: 'away-off',
      }),
    });

    expect(result).toMatchObject({
      kind: 'closed',
      question: { status: 'withdrawn', answeredIn: 'terminal' },
      item: { id: needsYouItemId },
    });
    expect(
      await world.database.links.hasOpenForNeedsYouItem({
        transaction: world.database.database.system,
        needsYouItemId,
      }),
    ).toBe(false);
  });

  it('leaves the item waiting while another question is still open on it', async () => {
    const world = await ClosingWorld.open();
    const needsYouItemId = await world.database.needsYouItemId();
    const first = AgentQuestionFixtures.recording({ needsYouItemId });
    await world.database.questions.record(first);
    await world.database.questions.record(
      AgentQuestionFixtures.recording({ needsYouItemId }),
    );

    const result = await world.closing.closeFromTerminal({
      workspaceId: foundingWorkspaceId,
      principalId: questionIds.studioMac,
      answer: ClosingWorld.answer(first.id, { outcome: 'answered' }),
    });

    expect(result).toMatchObject({ kind: 'closed', item: null });
  });
});

describe.skipIf(databaseUrl === null)(
  'Postgres terminal answer after a withdrawal',
  () => {
    it('answers a question withdrawn by the agent, once, and leaves its resolved item alone', async () => {
      const world = await ClosingWorld.open();
      const needsYouItemId = await world.database.needsYouItemId();
      const recording = AgentQuestionFixtures.recording({ needsYouItemId });
      await world.database.questions.record(recording);
      await world.closing.closeFromTerminal({
        workspaceId: foundingWorkspaceId,
        principalId: questionIds.studioMac,
        answer: ClosingWorld.answer(recording.id, {
          outcome: 'withdrawn',
          reason: 'agent',
        }),
      });
      const answer = ClosingWorld.answer(recording.id, { outcome: 'answered' });

      const first = await world.closing.closeFromTerminal({
        workspaceId: foundingWorkspaceId,
        principalId: questionIds.studioMac,
        answer,
      });
      const second = await world.closing.closeFromTerminal({
        workspaceId: foundingWorkspaceId,
        principalId: questionIds.studioMac,
        answer,
      });

      expect(first).toMatchObject({
        kind: 'closed',
        question: { status: 'answered', answeredIn: 'terminal' },
        item: null,
      });
      expect(second).toEqual({ kind: 'already_closed' });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'Postgres terminal close refusals',
  () => {
    it('answers a closed question as already closed, and an unknown or another principal’s as not found', async () => {
      const world = await ClosingWorld.open();
      const recording = AgentQuestionFixtures.recording();
      await world.database.questions.record(recording);
      await world.database.questions.answer(
        recording.id,
        AgentQuestionFixtures.answerMessage(recording.id),
        questionIds.ada,
        foundingWorkspaceId,
      );
      const answer = ClosingWorld.answer(recording.id, {
        outcome: 'withdrawn',
      });

      const closed = await world.closing.closeFromTerminal({
        workspaceId: foundingWorkspaceId,
        principalId: questionIds.studioMac,
        answer,
      });
      const stranger = await world.closing.closeFromTerminal({
        workspaceId: foundingWorkspaceId,
        principalId: questionIds.otherMac,
        answer,
      });
      const unknown = await world.closing.closeFromTerminal({
        workspaceId: foundingWorkspaceId,
        principalId: questionIds.studioMac,
        answer: ClosingWorld.answer(randomUUID(), { outcome: 'withdrawn' }),
      });

      expect(closed).toEqual({ kind: 'already_closed' });
      expect(stranger).toEqual({ kind: 'not_found' });
      expect(unknown).toEqual({ kind: 'not_found' });
      expect(await world.database.questions.find(recording.id)).toMatchObject({
        status: 'answered',
        answeredIn: 'dash',
      });
    });
  },
);

describe.skipIf(databaseUrl === null)('Postgres session cancel', () => {
  it('cancels on the transaction it runs on, so a rollback leaves the question open', async () => {
    const world = await ClosingWorld.open();
    const recording = AgentQuestionFixtures.recording();
    await world.database.questions.record(recording);

    await world.database.database.system
      .transaction(async (transaction) => {
        const cancelled = await world.database.questions.cancelSession(
          questionIds.studioMac,
          AgentQuestionFixtures.SESSION,
          { transaction },
        );
        expect(cancelled).toHaveLength(1);
        throw new Error('roll back');
      })
      .catch(() => undefined);

    expect(await world.database.questions.find(recording.id)).toMatchObject({
      status: 'open',
    });
  });
});
