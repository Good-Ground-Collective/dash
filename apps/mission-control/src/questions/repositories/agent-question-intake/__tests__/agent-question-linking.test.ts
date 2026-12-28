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
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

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
      workspaceId: foundingWorkspaceId,
      reportedBy: principalId,
      sessionId: AgentQuestionFixtures.SESSION,
      agentId: null,
      question: null,
      kind: 'stopped_responding',
    });
    if (lost === null) throw new Error('The session had an open item');
    return lost.id;
  }

  static async resolvedAt(id: string): Promise<string | null | undefined> {
    const item = await world.items.findAgentItem({
      id,
      workspaceId: foundingWorkspaceId,
    });
    return item?.resolvedAt;
  }
}

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionIntakeRepository for a lost session',
  () => {
    it('resolves the lost-session item as resumed and opens a needs_input item linked to the question', async () => {
      const { intake, items, questions } = world;
      const lostId = await LostSession.open();
      const message = AgentQuestionFixtures.message();

      const result = await intake.intake({
        workspaceId: foundingWorkspaceId,
        principalId,
        message,
      });

      expect(result).toMatchObject({
        kind: 'recorded',
        item: { kind: 'needs_input', sessionId: AgentQuestionFixtures.SESSION },
        resolved: [{ id: lostId, kind: 'stopped_responding' }],
      });
      const stored = await questions.find(message.id);
      expect(stored?.needsYouItemId).toBe(
        result.kind === 'recorded' ? result.item?.id : undefined,
      );
      const open = await items.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: questionIds.ada,
      });
      expect(open).toHaveLength(1);
      expect(open[0]).toMatchObject({
        kind: 'needs_input',
        asks: [{ questionId: message.id }],
      });
      expect(await LostSession.resolvedAt(lostId)).not.toBe(null);
    });

    it('rolls the resolution back when the new item cannot be opened', async () => {
      const { intake, items, questions } = world;
      const lostId = await LostSession.open();
      const open = items.open.bind(items);
      vi.spyOn(items, 'open')
        .mockImplementationOnce(open)
        .mockRejectedValueOnce(new Error('The item could not be opened'));
      const message = AgentQuestionFixtures.message();

      await expect(
        intake.intake({
          workspaceId: foundingWorkspaceId,
          principalId,
          message,
        }),
      ).rejects.toThrow('The item could not be opened');

      expect(await questions.find(message.id)).toBeNull();
      expect(await LostSession.resolvedAt(lostId)).toBeNull();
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
        intake.intake({
          workspaceId: foundingWorkspaceId,
          principalId,
          message: first,
        }),
        intake.intake({
          workspaceId: foundingWorkspaceId,
          principalId,
          message: second,
        }),
      ]);

      const stored = await Promise.all([
        questions.find(first.id),
        questions.find(second.id),
      ]);
      const itemId = stored[0]?.needsYouItemId;
      expect(itemId).toEqual(expect.any(String));
      expect(stored[1]?.needsYouItemId).toBe(itemId);
      const open = await items.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: questionIds.ada,
      });
      expect(open).toHaveLength(1);
      expect(open[0]).toMatchObject({ id: itemId, kind: 'needs_input' });
      expect(await LostSession.resolvedAt(lostId)).not.toBe(null);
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

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionIntakeRepository holding a question',
  () => {
    it('stores a held question without opening an item', async () => {
      const { intake, items, questions } = world;
      const message = AgentQuestionFixtures.message();

      const result = await intake.intake({
        workspaceId: foundingWorkspaceId,
        principalId,
        message,
        hold: true,
      });

      expect(result).toMatchObject({ kind: 'recorded', item: null });
      expect((await questions.find(message.id))?.needsYouItemId).toBeNull();
      expect(
        await items.listOpen({
          workspaceId: foundingWorkspaceId,
          userId: questionIds.ada,
        }),
      ).toEqual([]);
    });

    it('releases a held question into a new needs_input item, once', async () => {
      const { intake, items, questions } = world;
      const message = AgentQuestionFixtures.message();
      await intake.intake({
        workspaceId: foundingWorkspaceId,
        principalId,
        message,
        hold: true,
      });
      const release = { principalId, questionId: message.id };

      const released = await intake.release(release);
      const again = await intake.release(release);

      expect(released).toMatchObject({
        kind: 'released',
        item: { kind: 'needs_input' },
      });
      expect(again).toEqual({ kind: 'not_held' });
      expect(
        await items.listOpen({
          workspaceId: foundingWorkspaceId,
          userId: questionIds.ada,
        }),
      ).toHaveLength(1);
      expect((await questions.find(message.id))?.needsYouItemId).toBe(
        released.kind === 'released' ? released.item?.id : undefined,
      );
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionIntakeRepository releasing a held question',
  () => {
    it('replaces a lost-session item with the item that asks it', async () => {
      const { intake, items } = world;
      const lostId = await LostSession.open();
      const message = AgentQuestionFixtures.message();
      await intake.intake({
        workspaceId: foundingWorkspaceId,
        principalId,
        message,
        hold: true,
      });

      const released = await intake.release({
        principalId,
        questionId: message.id,
      });

      expect(released).toMatchObject({
        kind: 'released',
        resolved: [{ id: lostId }],
      });
      expect(
        await items.listOpen({
          workspaceId: foundingWorkspaceId,
          userId: questionIds.ada,
        }),
      ).toHaveLength(1);
    });

    it('releases nothing for a question that is closed, unknown or another principal’s', async () => {
      const { intake, questions } = world;
      const message = AgentQuestionFixtures.message();
      await intake.intake({
        workspaceId: foundingWorkspaceId,
        principalId,
        message,
        hold: true,
      });
      await questions.closeUnanswered({
        id: message.id,
        outcome: 'withdrawn',
        workspaceId: foundingWorkspaceId,
      });
      const release = (props: { principalId: string; questionId: string }) =>
        intake.release(props);

      const results = await Promise.all([
        release({ principalId, questionId: message.id }),
        release({
          principalId,
          questionId: AgentQuestionFixtures.message().id,
        }),
        release({ principalId: questionIds.otherMac, questionId: message.id }),
      ]);

      expect(results).toEqual([
        { kind: 'not_held' },
        { kind: 'not_held' },
        { kind: 'not_held' },
      ]);
    });
  },
);
