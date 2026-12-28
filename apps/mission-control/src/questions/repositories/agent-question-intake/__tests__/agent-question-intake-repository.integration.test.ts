import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import {
  AgentQuestionFixtures,
  questionIds,
} from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionIntakeWorld } from '#src/questions/__tests__/support/agent-question-intake-world.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;
let world: AgentQuestionIntakeWorld;

const elsewhere = 'e0000000-0000-4000-8000-0000000000ee';
const principalId = questionIds.studioMac;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_question_release_workspaces',
    });
  }
});

beforeEach(async () => {
  if (store === undefined) return;
  await store.reset();
  const { system } = store.database;
  await system
    .insert(workspaceTable)
    .values({ id: elsewhere, name: 'Another workspace' })
    .onConflictDoNothing();
  await system
    .update(serviceProfileTable)
    .set({ workspaceId: elsewhere })
    .where(eq(serviceProfileTable.principalId, principalId));
  world = new AgentQuestionIntakeWorld(store);
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentQuestionIntakeRepository releasing outside the founding workspace',
  () => {
    it('opens the item in the workspace of the reporting account', async () => {
      const { intake, items } = world;
      const message = AgentQuestionFixtures.message();
      await intake.intake({
        workspaceId: elsewhere,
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
        item: { kind: 'needs_input' },
      });
      await expect(
        items.listOpen({ workspaceId: elsewhere, userId: questionIds.ada }),
      ).resolves.toMatchObject([{ asks: [{ questionId: message.id }] }]);
      await expect(
        items.listOpen({
          workspaceId: foundingWorkspaceId,
          userId: questionIds.ada,
        }),
      ).resolves.toEqual([]);
    });

    it('releases nothing for a principal with no service profile', async () => {
      await expect(
        world.intake.release({
          principalId: randomUUID(),
          questionId: randomUUID(),
        }),
      ).resolves.toEqual({ kind: 'not_held' });
    });
  },
);
