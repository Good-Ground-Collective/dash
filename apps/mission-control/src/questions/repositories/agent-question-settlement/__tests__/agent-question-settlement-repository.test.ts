import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionIntakeWorld } from '#src/questions/__tests__/support/agent-question-intake-world.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { AnsweredItemWorld } from '#src/questions/__tests__/support/answered-item-world.ts';
import { LockGate } from '#src/questions/__tests__/support/lock-gate.ts';
import { AgentQuestionLinking } from '#src/questions/repositories/agent-question-intake/agent-question-linking.ts';
import { AgentQuestionSettling } from '#src/questions/repositories/agent-question-settlement/agent-question-settling.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const principalId = questionIds.studioMac;
let store: AgentQuestionsDatabase | undefined;
let world: AgentQuestionIntakeWorld;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_question_settlement',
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

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionSettlementRepository',
  () => {
    it('resolves an item that no open question is linked to', async () => {
      const item = await AnsweredItemWorld.open(world);

      const resolved = await world.settlement.resolveWhenNothingIsAsked(
        item,
        foundingWorkspaceId,
      );

      expect(resolved.map(({ id }) => id)).toEqual([item.id]);
    });

    it('leaves an item with an open question unresolved, and one already resolved alone', async () => {
      const item = await AnsweredItemWorld.open(world);
      const second = AgentQuestionFixtures.message();
      await world.intake.intake({
        workspaceId: foundingWorkspaceId,
        principalId,
        message: second,
      });

      expect(
        await world.settlement.resolveWhenNothingIsAsked(
          item,
          foundingWorkspaceId,
        ),
      ).toEqual([]);

      await world.questions.close(second.id, 'withdrawn', 'terminal');
      await world.settlement.resolveWhenNothingIsAsked(
        item,
        foundingWorkspaceId,
      );
      expect(
        await world.settlement.resolveWhenNothingIsAsked(
          item,
          foundingWorkspaceId,
        ),
      ).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionSettlementRepository against a concurrent intake',
  () => {
    it('lets intake link first: the resolution waits for it, sees the open question and leaves the item unresolved', async () => {
      const item = await AnsweredItemWorld.open(world);
      const second = AgentQuestionFixtures.message();
      const hold = new LockGate();
      const linked = new LockGate();

      const intake = store?.database.system.transaction(async (transaction) => {
        await AgentQuestionLinking.link({
          workspaceId: foundingWorkspaceId,
          questions: world.questions,
          items: world.items,
          questionItems: world.questionItems,
          principalId,
          message: second,
          transaction,
        });
        linked.open();
        await hold.opened;
      });
      await linked.opened;
      const resolution = world.settlement.resolveWhenNothingIsAsked(
        item,
        foundingWorkspaceId,
      );

      expect(await LockGate.stillWaiting(resolution)).toBe(true);
      hold.open();
      await intake;

      expect(await resolution).toEqual([]);
      const open = await world.items.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: questionIds.ada,
      });
      expect(open.map(({ id }) => id)).toEqual([item.id]);
      expect(await world.questions.find(second.id)).toMatchObject({
        needsYouItemId: item.id,
        status: 'open',
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionSettlementRepository resolving ahead of a concurrent intake',
  () => {
    it('lets the resolution go first: intake waits for it, then opens a fresh item for the new question', async () => {
      const item = await AnsweredItemWorld.open(world);
      const second = AgentQuestionFixtures.message();
      const hold = new LockGate();
      const resolved = new LockGate();

      const resolution = store?.database.system.transaction(
        async (transaction) => {
          const done = await AgentQuestionSettling.resolveWhenNothingIsAsked({
            items: world.items,
            questionItems: world.questionItems,
            questions: world.links,
            item,
            transaction,
          });
          resolved.open();
          await hold.opened;
          return done;
        },
      );
      await resolved.opened;
      const intake = world.intake.intake({
        workspaceId: foundingWorkspaceId,
        principalId,
        message: second,
      });

      expect(await LockGate.stillWaiting(intake)).toBe(true);
      hold.open();

      expect((await resolution)?.map(({ id }) => id)).toEqual([item.id]);
      const result = await intake;
      const fresh = result.kind === 'recorded' ? result.item : null;
      expect(fresh?.id).not.toBe(item.id);
      expect(fresh?.resolvedAt).toBeNull();
      expect((await world.questions.find(second.id))?.needsYouItemId).toBe(
        fresh?.id,
      );
      const open = await world.items.listOpen({
        workspaceId: foundingWorkspaceId,
        userId: questionIds.ada,
      });
      expect(open.map(({ id }) => id)).toEqual([fresh?.id]);
    });
  },
);
