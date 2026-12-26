import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { missionNoteTable } from '#src/memory/repositories/mission-notes/mission-notes-table.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import {
  benches,
  senders,
  sharedPeople,
  SharedQuestionsWorld,
  workspaceB,
} from '#src/questions/__tests__/support/members/shared-questions-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;
let world: SharedQuestionsWorld;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_member_questions',
    });
  }
});

beforeEach(async () => {
  if (databaseUrl !== null) {
    world = await SharedQuestionsWorld.start({
      store: AgentQuestionsDatabase.required(store),
    });
  }
});

afterEach(async () => {
  if (databaseUrl !== null) await world.stop();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'A colleague of the agent’s owner',
  () => {
    it('reads the question, and reads who answered it afterwards', async () => {
      const asked = await world.ask();

      const open = await world.read(senders.grace, asked.questionId);
      await world.answer(senders.grace, asked);
      const closed = await world.read(senders.ada, asked.questionId);

      expect(open).toMatchObject({
        statusCode: 200,
        body: { status: 'open', answeredBy: null },
      });
      expect(closed.body).toMatchObject({
        status: 'answered',
        answeredBy: { userId: sharedPeople.grace, name: 'Grace' },
      });
    });

    it('answers it, and the agent’s inbox gets exactly that answer', async () => {
      const asked = await world.ask(
        'founding',
        AgentQuestionFixtures.messageWithLinksAndKeepDecision(),
      );

      const response = await world.answer(senders.grace, asked);

      expect(response.statusCode).toBe(200);
      expect(await world.store.questions.find(asked.questionId)).toMatchObject({
        answeredByUserId: sharedPeople.grace,
      });
      const inbox = await world.store.questions.claimAnswered(benches.founding);
      expect(inbox.map(({ answer }) => answer)).toEqual([response.body]);
      const decisions = await world.store.database.orm
        .select()
        .from(missionNoteTable)
        .where(eq(missionNoteTable.questionId, asked.questionId));
      expect(decisions.map(({ ownerUserId }) => ownerUserId)).toEqual([
        sharedPeople.grace,
      ]);
    });

    it('dismisses the request from their own list and the owner’s, and nobody else’s', async () => {
      const asked = await world.ask();
      await world.store.questions.close(
        asked.questionId,
        'withdrawn',
        'terminal',
      );

      const response = await world.dismiss(senders.grace, asked.itemId);

      expect(response.statusCode).toBe(200);
      expect(await world.listed(senders.grace)).toEqual([]);
      expect(await world.listed(senders.ada)).toEqual([]);
      expect(await world.listed(senders.noor)).toEqual([asked.itemId]);
    });
  },
);

describe.skipIf(databaseUrl === null)('Another workspace’s item', () => {
  it.each([
    { side: 'founding', stranger: senders.bea },
    { side: 'b', stranger: senders.ada },
  ] as const)(
    'of $side answers the outsider exactly as an unknown id does',
    async ({ side, stranger }) => {
      const asked = await world.ask(side);
      const unknown = { itemId: randomUUID(), questionId: randomUUID() };

      const refused = [
        await world.read(stranger, asked.questionId),
        await world.answer(stranger, asked),
        await world.dismiss(stranger, asked.itemId),
      ];
      const missing = [
        await world.read(stranger, unknown.questionId),
        await world.answer(stranger, unknown),
        await world.dismiss(stranger, unknown.itemId),
      ];

      expect(refused).toEqual(missing);
      expect(refused.map(({ statusCode }) => statusCode)).toEqual([
        404, 404, 404,
      ]);
      expect(await world.store.questions.find(asked.questionId)).toMatchObject({
        status: 'open',
        answer: null,
      });
      expect(world.published).toEqual([]);
    },
  );
});

describe.skipIf(databaseUrl === null)(
  'A session with no workspace to act in',
  () => {
    it.each([
      { name: 'one the person has left', workspaceId: workspaceB },
      { name: 'none', workspaceId: null },
    ])(
      'answers 409 on read, answer and dismiss when it names $name',
      async ({ workspaceId }) => {
        const asked = await world.ask();
        const sender = { userId: sharedPeople.grace, workspaceId };
        const refusal = {
          statusCode: 409,
          body: {
            statusCode: 409,
            code: 'NO_ACTIVE_WORKSPACE',
            error: 'Conflict',
            message: 'Switch to one of your workspaces first.',
          },
        };

        const responses = [
          await world.read(sender, asked.questionId),
          await world.answer(sender, asked),
          await world.dismiss(sender, asked.itemId),
        ];

        expect(sender.workspaceId).not.toBe(foundingWorkspaceId);
        expect(responses).toEqual([refusal, refusal, refusal]);
      },
    );
  },
);
