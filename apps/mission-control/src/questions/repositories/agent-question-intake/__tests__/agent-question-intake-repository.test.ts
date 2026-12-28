import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { agentSessionTable } from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionIntakeWorld } from '#src/questions/__tests__/support/agent-question-intake-world.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;
let world: AgentQuestionIntakeWorld;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_question_intake',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

beforeEach(async () => {
  await store?.reset();
  if (store !== undefined) {
    world = new AgentQuestionIntakeWorld(store);
  }
});

const principalId = questionIds.studioMac;
const asked = { workspaceId: foundingWorkspaceId, principalId };
const asAda = { workspaceId: foundingWorkspaceId, userId: questionIds.ada };

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionIntakeRepository',
  () => {
    it('opens a needs_input item for a session without one and links the question to it', async () => {
      const { intake, questions } = world;
      const message = AgentQuestionFixtures.message();

      const result = await intake.intake({ ...asked, message });

      expect(result).toMatchObject({
        kind: 'recorded',
        item: { kind: 'needs_input', sessionId: AgentQuestionFixtures.SESSION },
      });
      const stored = await questions.find(message.id);
      expect(stored?.needsYouItemId).toBe(
        result.kind === 'recorded' ? result.item?.id : undefined,
      );
    });

    it('links the question to the item a heartbeat already opened and opens no second one', async () => {
      const { intake, items, questions } = world;
      const opened = await items.open({
        workspaceId: foundingWorkspaceId,
        reportedBy: principalId,
        sessionId: AgentQuestionFixtures.SESSION,
        agentId: null,
        question: { text: 'Which?' },
        kind: 'needs_input',
      });
      const message = AgentQuestionFixtures.message();

      await intake.intake({ ...asked, message });

      expect((await questions.find(message.id))?.needsYouItemId).toBe(
        opened?.id,
      );
      expect(await items.listOpen(asAda)).toHaveLength(1);
    });

    it('leaves a question already stored alone and opens nothing', async () => {
      const { intake, items } = world;
      const message = AgentQuestionFixtures.message();
      await intake.intake({ ...asked, message });

      const again = await intake.intake({ ...asked, message });

      expect(again).toMatchObject({ kind: 'existing' });
      expect(await items.listOpen(asAda)).toHaveLength(1);
    });

    it('refuses a question id another principal stored', async () => {
      const { intake } = world;
      const message = AgentQuestionFixtures.message();
      await intake.intake({ ...asked, message });

      const result = await intake.intake({
        workspaceId: foundingWorkspaceId,
        principalId: questionIds.otherMac,
        message,
      });

      expect(result).toEqual({ kind: 'held_by_other_principal' });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionIntakeRepository when an item cannot be opened',
  () => {
    it('keeps the question out of the database when its item cannot be opened', async () => {
      const { intake, items, questions } = world;
      vi.spyOn(items, 'open').mockRejectedValue(
        new Error('The item could not be opened'),
      );
      const message = AgentQuestionFixtures.message();

      await expect(intake.intake({ ...asked, message })).rejects.toThrow(
        'The item could not be opened',
      );

      expect(await questions.find(message.id)).toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionIntakeRepository for an ended session',
  () => {
    it.each(['complete', 'failed', 'error'] as const)(
      'stores a session-level question without an item once its session row is %s',
      async (status) => {
        const { intake, items, questions } = world;
        await store?.database.system.insert(agentSessionTable).values({
          reportedBy: principalId,
          workspaceId: foundingWorkspaceId,
          sessionId: AgentQuestionFixtures.SESSION,
          reporterName: 'studio-mac',
          harness: 'claude-code',
          status,
          highestSeq: 1,
          reportedAt: new Date(),
        });
        const message = AgentQuestionFixtures.message();

        const result = await intake.intake({ ...asked, message });

        expect(result).toMatchObject({ kind: 'recorded', item: null });
        expect(await items.listOpen(asAda)).toEqual([]);
        expect((await questions.find(message.id))?.needsYouItemId).toBeNull();
      },
    );
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionIntakeRepository for a subagent',
  () => {
    it.each(['complete', 'failed', 'error'] as const)(
      'stores a subagent question without an item once its own row is %s under an active session',
      async (status) => {
        const { intake, items, questions } = world;
        const row = {
          reportedBy: principalId,
          workspaceId: foundingWorkspaceId,
          sessionId: AgentQuestionFixtures.SESSION,
          reporterName: 'studio-mac',
          harness: 'claude-code',
          highestSeq: 1,
          reportedAt: new Date(),
        };
        await store?.database.system.insert(agentSessionTable).values([
          { ...row, status: 'working' },
          { ...row, agentId: 'explore-1', status },
        ]);
        const message = AgentQuestionFixtures.message();
        message.payload.agentId = 'explore-1';

        const result = await intake.intake({ ...asked, message });

        expect(result).toMatchObject({ kind: 'recorded', item: null });
        expect(await items.listOpen(asAda)).toEqual([]);
        expect((await questions.find(message.id))?.needsYouItemId).toBeNull();
      },
    );

    it('opens an item for a subagent whose own row is still working', async () => {
      const { intake, items } = world;
      await store?.database.system.insert(agentSessionTable).values({
        reportedBy: principalId,
        workspaceId: foundingWorkspaceId,
        sessionId: AgentQuestionFixtures.SESSION,
        agentId: 'explore-1',
        reporterName: 'studio-mac',
        harness: 'claude-code',
        status: 'working',
        highestSeq: 1,
        reportedAt: new Date(),
      });
      const message = AgentQuestionFixtures.message();
      message.payload.agentId = 'explore-1';

      const result = await intake.intake({ ...asked, message });

      expect(result).toMatchObject({
        kind: 'recorded',
        item: { agentId: 'explore-1' },
      });
      expect(await items.listOpen(asAda)).toHaveLength(1);
    });
  },
);

describe.skipIf(databaseUrl === null)('Needs you listing asks', () => {
  it('lists the open question on its item and nothing once it is answered', async () => {
    const { intake, items, questions } = world;
    const message = AgentQuestionFixtures.message();
    await intake.intake({ ...asked, message });

    const [open] = await items.listOpen(asAda);
    await questions.answer(
      message.id,
      AgentQuestionFixtures.answerMessage(message.id),
      questionIds.ada,
      foundingWorkspaceId,
    );
    const [answered] = await items.listOpen(asAda);

    expect(open).toMatchObject({
      asks: [
        {
          questionId: message.id,
          context: message.payload.context,
          questions: message.payload.questions,
          blocking: true,
        },
      ],
    });
    expect(answered).not.toHaveProperty('asks');
  });

  it('leaves asks off an item no question is linked to', async () => {
    const { items } = world;
    await items.open({
      workspaceId: foundingWorkspaceId,
      reportedBy: principalId,
      sessionId: 'session-without-questions',
      agentId: null,
      question: { text: 'Which?' },
      kind: 'needs_input',
    });

    const [item] = await items.listOpen(asAda);

    expect(item).not.toHaveProperty('asks');
  });
});

describe.skipIf(databaseUrl === null)(
  'Needs you listing asks with several questions on one item',
  () => {
    it('lists every open question newest first and leaves the answered one out', async () => {
      const { intake, items, questions } = world;
      const oldest = AgentQuestionFixtures.message();
      const answered = AgentQuestionFixtures.message();
      const newest = AgentQuestionFixtures.message();
      for (const message of [oldest, answered, newest]) {
        await intake.intake({ ...asked, message });
      }

      await questions.answer(
        answered.id,
        AgentQuestionFixtures.answerMessage(answered.id),
        questionIds.ada,
        foundingWorkspaceId,
      );
      const listed = await items.listOpen(asAda);

      const storedNewest = await questions.find(newest.id);
      const storedOldest = await questions.find(oldest.id);

      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({
        asks: [
          {
            questionId: newest.id,
            openedAt: storedNewest?.openedAt.toISOString(),
          },
          {
            questionId: oldest.id,
            openedAt: storedOldest?.openedAt.toISOString(),
          },
        ],
      });
      expect(listed[0]).toHaveProperty('asks.length', 2);
    });

    it('lists no asks when every question linked to the item is answered', async () => {
      const { intake, items, questions } = world;
      const older = AgentQuestionFixtures.message();
      const newer = AgentQuestionFixtures.message();
      await intake.intake({ ...asked, message: older });
      await intake.intake({ ...asked, message: newer });

      for (const message of [older, newer]) {
        await questions.answer(
          message.id,
          AgentQuestionFixtures.answerMessage(message.id),
          questionIds.ada,
          foundingWorkspaceId,
        );
      }
      const listed = await items.listOpen(asAda);

      expect(listed[0]).not.toHaveProperty('asks');
    });
  },
);
