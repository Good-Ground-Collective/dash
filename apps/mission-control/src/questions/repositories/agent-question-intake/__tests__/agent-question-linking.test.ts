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

import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionIntakeWorld } from '#src/questions/__tests__/support/agent-question-intake-world.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { LockGate } from '#src/questions/__tests__/support/lock-gate.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;
let world: AgentQuestionIntakeWorld;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_question_intake_lost',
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

class LostSession {
  /** Opens the `stopped_responding` item that holds the session's slot, answering its id. */
  static async open(): Promise<string> {
    const lost = await world.items.open({
      reportedBy: principalId,
      sessionId: AgentQuestionFixtures.SESSION,
      agentId: null,
      question: null,
      kind: 'stopped_responding',
    });
    if (lost === null) throw new Error('The session had an open item');
    return lost.id;
  }
}

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionIntakeRepository for a lost session',
  () => {
    it('resolves the lost-session item as resumed and opens a needs_input item linked to the question', async () => {
      const { intake, items, questions } = world;
      const lostId = await LostSession.open();
      const message = AgentQuestionFixtures.message();

      const result = await intake.intake({ principalId, message });

      expect(result).toMatchObject({
        kind: 'recorded',
        item: { kind: 'needs_input', sessionId: AgentQuestionFixtures.SESSION },
        resolved: [{ id: lostId, kind: 'stopped_responding' }],
      });
      const stored = await questions.find(message.id);
      expect(stored?.needsYouItemId).toBe(
        result.kind === 'recorded' ? result.item?.id : undefined,
      );
      const open = await items.listOpen({ userId: questionIds.ada });
      expect(open).toHaveLength(1);
      expect(open[0]).toMatchObject({
        kind: 'needs_input',
        asks: [{ questionId: message.id }],
      });
      expect((await items.findAgentItem({ id: lostId }))?.resolvedAt).not.toBe(
        null,
      );
    });

    it('rolls the resolution back when the new item cannot be opened', async () => {
      const { intake, items, questions } = world;
      const lostId = await LostSession.open();
      const open = items.open.bind(items);
      vi.spyOn(items, 'open')
        .mockImplementationOnce(open)
        .mockRejectedValueOnce(new Error('The item could not be opened'));
      const message = AgentQuestionFixtures.message();

      await expect(intake.intake({ principalId, message })).rejects.toThrow(
        'The item could not be opened',
      );

      expect(await questions.find(message.id)).toBeNull();
      expect(
        (await items.findAgentItem({ id: lostId }))?.resolvedAt,
      ).toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionIntakeRepository for racing intakes on a lost session',
  () => {
    it('links both questions to one needs_input item when two intakes race for the same lost session', async () => {
      const { intake, items, questions, questionItems } = world;
      const lostId = await LostSession.open();
      const findOpen = questionItems.findOpen.bind(questionItems);
      const bothLooked = new LockGate();
      let looked = 0;
      vi.spyOn(questionItems, 'findOpen').mockImplementation(async (props) => {
        const found = await findOpen(props);
        looked += 1;
        if (looked === 2) bothLooked.open();
        if (looked <= 2) await bothLooked.opened;
        return found;
      });
      const first = AgentQuestionFixtures.message();
      const second = AgentQuestionFixtures.message();

      const results = await Promise.all([
        intake.intake({ principalId, message: first }),
        intake.intake({ principalId, message: second }),
      ]);

      const stored = await Promise.all([
        questions.find(first.id),
        questions.find(second.id),
      ]);
      const itemId = stored[0]?.needsYouItemId;
      expect(itemId).toEqual(expect.any(String));
      expect(stored[1]?.needsYouItemId).toBe(itemId);
      const open = await items.listOpen({ userId: questionIds.ada });
      expect(open).toHaveLength(1);
      expect(open[0]).toMatchObject({ id: itemId, kind: 'needs_input' });
      expect((await items.findAgentItem({ id: lostId }))?.resolvedAt).not.toBe(
        null,
      );
      const resolutions = results.flatMap((result) =>
        result.kind === 'recorded' ? result.resolved : [],
      );
      expect(resolutions).toMatchObject([{ id: lostId }]);
      expect(
        results.map((result) =>
          result.kind === 'recorded' ? result.item?.id : undefined,
        ),
      ).toEqual([itemId, itemId]);
    });
  },
);
