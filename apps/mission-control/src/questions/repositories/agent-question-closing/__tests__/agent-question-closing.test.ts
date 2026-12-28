import { setTimeout as sleep } from 'node:timers/promises';

import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { DrizzleNeedsYouItemQuestions } from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionIntakeWorld } from '#src/questions/__tests__/support/agent-question-intake-world.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import type { AgentQuestionClosingResult } from '#src/questions/contracts/agent-question-closing-result.ts';
import type { MailboxAnswer } from '#src/questions/contracts/mailbox-batch.ts';
import { AgentQuestionClosing } from '#src/questions/repositories/agent-question-closing/agent-question-closing.ts';
import { DrizzleAgentQuestionClosingRepository } from '#src/questions/repositories/agent-question-closing/agent-question-closing-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_question_closing_concurrency',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

const principalId = questionIds.studioMac;

/** Two transactions racing on one test database: the first closes a question and holds its transaction open until `finish`. */
class ClosingRace {
  readonly database: AgentQuestionsDatabase;
  readonly closing: DrizzleAgentQuestionClosingRepository;
  readonly intake: AgentQuestionIntakeWorld['intake'];
  private readonly gate = Promise.withResolvers<void>();
  private readonly entered = Promise.withResolvers<void>();

  private constructor(database: AgentQuestionsDatabase) {
    this.database = database;
    this.closing = new DrizzleAgentQuestionClosingRepository({
      database: database.database,
      questions: database.questions,
      links: database.links,
      items: new DrizzleNeedsYouItemRepository({
        database: database.database,
      }),
      questionItems: new DrizzleNeedsYouItemQuestions(),
    });
    this.intake = new AgentQuestionIntakeWorld(database).intake;
  }

  /** Closes `questionId` in a transaction that stays open until `finish`, and answers once the close has done its writes. */
  async holdClose(questionId: string): Promise<{
    finish: () => Promise<AgentQuestionClosingResult>;
  }> {
    const { database } = this.database;
    const held = database.system.transaction(async (transaction) => {
      const result = await AgentQuestionClosing.close({
        questions: this.database.questions,
        links: this.database.links,
        items: new DrizzleNeedsYouItemRepository({ database }),
        questionItems: new DrizzleNeedsYouItemQuestions(),
        principalId,
        answer: ClosingRace.answerFor(questionId),
        transaction,
      });
      this.entered.resolve();
      await this.gate.promise;
      return result;
    });
    await this.entered.promise;
    return {
      finish: async () => {
        this.gate.resolve();
        return held;
      },
    };
  }

  async itemResolvedAt(id: string): Promise<Date | null | undefined> {
    const [item] = await this.database.database.system
      .select()
      .from(needsYouItemTable)
      .where(eq(needsYouItemTable.id, id));
    return item?.resolvedAt;
  }

  /** Whether `work` is still waiting after a pause long enough for an unlocked run to have finished. */
  static async isBlocked(work: Promise<unknown>): Promise<boolean> {
    let settled = false;
    void work.then(
      () => (settled = true),
      () => (settled = true),
    );
    await sleep(300);
    return !settled;
  }

  static answerFor(questionId: string): MailboxAnswer {
    const message = AgentQuestionFixtures.terminalMessage(questionId);
    return {
      ...message,
      payload: {
        ...message.payload,
        outcome: 'answered',
        answeredIn: 'terminal',
      },
    };
  }

  static async open(): Promise<ClosingRace> {
    const database = AgentQuestionsDatabase.required(store);
    await database.reset();
    return new ClosingRace(database);
  }
}

describe.skipIf(databaseUrl === null)('Postgres concurrent closes', () => {
  it('resolves a shared item exactly once when two of its questions close together', async () => {
    const race = await ClosingRace.open();
    const needsYouItemId = await race.database.needsYouItemId();
    const first = AgentQuestionFixtures.recording({ needsYouItemId });
    const second = AgentQuestionFixtures.recording({ needsYouItemId });
    await race.database.questions.record(first);
    await race.database.questions.record(second);

    const held = await race.holdClose(first.id);
    const other = race.closing.closeFromTerminal({
      workspaceId: foundingWorkspaceId,
      principalId,
      answer: ClosingRace.answerFor(second.id),
    });
    const waited = await ClosingRace.isBlocked(other);
    const firstResult = await held.finish();
    const secondResult = await other;

    expect(waited).toBe(true);
    expect(firstResult).toMatchObject({ kind: 'closed', item: null });
    expect(secondResult).toMatchObject({
      kind: 'closed',
      item: { id: needsYouItemId },
    });
    expect(
      await race.database.links.hasOpenForNeedsYouItem({
        transaction: race.database.database.system,
        needsYouItemId,
      }),
    ).toBe(false);
    expect(await race.itemResolvedAt(needsYouItemId)).not.toBeNull();
  });

  it('opens a fresh item for a question ingested while the last open question of an item closes', async () => {
    const race = await ClosingRace.open();
    const needsYouItemId = await race.database.needsYouItemId();
    const closing = AgentQuestionFixtures.recording({ needsYouItemId });
    await race.database.questions.record(closing);

    const held = await race.holdClose(closing.id);
    const message = AgentQuestionFixtures.message();
    const intake = race.intake.intake({
      workspaceId: foundingWorkspaceId,
      principalId,
      message,
    });
    const waited = await ClosingRace.isBlocked(intake);
    const closeResult = await held.finish();
    const intakeResult = await intake;

    expect(waited).toBe(true);
    expect(closeResult).toMatchObject({
      kind: 'closed',
      item: { id: needsYouItemId },
    });
    expect(intakeResult).toMatchObject({ kind: 'recorded' });
    const stored = await race.database.questions.find(message.id);
    const linkedId = stored?.needsYouItemId ?? null;
    expect(linkedId).not.toBeNull();
    expect(linkedId).not.toBe(needsYouItemId);
    expect(await race.itemResolvedAt(linkedId ?? '')).toBeNull();
  });
});
