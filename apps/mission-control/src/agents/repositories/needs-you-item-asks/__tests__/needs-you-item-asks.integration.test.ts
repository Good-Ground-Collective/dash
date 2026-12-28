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

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemAsks } from '#src/agents/repositories/needs-you-item-asks/needs-you-item-asks.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { DrizzleArtifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { questionIds } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { ArtifactGateWorld } from '#src/questions/services/question-artifact-gate/__tests__/support/artifact-gate-world.ts';
import { GateThumbnails } from '#src/questions/services/question-artifact-gate/__tests__/support/gate-thumbnails.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;

const other = 'e0000000-0000-4000-8000-0000000000ee';
const otherBench = 'e0000000-0000-4000-8000-0000000000ef';
const attached: Record<string, { artifactId: string; questionId: string }> = {};

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_asks',
    });
  }
});

beforeEach(async () => {
  if (store === undefined) return;
  const { system } = store.database;
  await store.reset();
  await system
    .insert(workspaceTable)
    .values({ id: other, name: 'Another workspace' })
    .onConflictDoNothing();
  await system
    .insert(userTable)
    .values({ id: otherBench, name: 'Bench', email: 'other@example.com' });
  await system.insert(serviceProfileTable).values({
    principalId: otherBench,
    ownerUserId: questionIds.ada,
    workspaceId: other,
    description: 'A bench of the other workspace',
  });
  const world = ArtifactGateWorld.onPostgres(store);
  for (const workspaceId of [foundingWorkspaceId, other]) {
    const pending = await world.pending();
    await world.accept(pending);
    await GateThumbnails.finish({ renders: world.renders, pending });
    const questionId = await world.hold([pending]);
    attached[workspaceId] = { artifactId: pending.artifactId, questionId };
    await system
      .update(artifactTable)
      .set({
        workspaceId,
        ...(workspaceId === other && { serviceProfileId: otherBench }),
      })
      .where(eq(artifactTable.id, pending.artifactId));
  }
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null).each([
  { here: 'the founding workspace', viewing: foundingWorkspaceId },
  { here: 'another workspace', viewing: other },
])('Artifacts attached to Needs you asks in $here', ({ viewing }) => {
  const questionIdsAsked = () =>
    Object.values(attached).map(({ questionId }) => questionId);

  it('carries only the artifacts of that workspace, on the listed item', async () => {
    const { database } = AgentQuestionsDatabase.required(store);
    const world = ArtifactGateWorld.onPostgres(
      AgentQuestionsDatabase.required(store),
    );
    const open = await world.items.listOpen({
      userId: questionIds.ada,
      workspaceId: foundingWorkspaceId,
    });

    const items = await NeedsYouItemAsks.attach({
      executor: database.system,
      items: open.filter(
        (item): item is AgentNeedsYouItem => item.kind === 'needs_input',
      ),
      workspaceId: viewing,
      thumbnailOrigin: GateThumbnails.ORIGIN,
    });

    const carried = items
      .flatMap(({ asks }) => asks ?? [])
      .flatMap(({ artifacts }) => artifacts ?? []);
    expect(carried.map(({ artifactId }) => artifactId)).toEqual([
      attached[viewing]?.artifactId,
    ]);
    expect(carried[0]?.variants[0]?.thumbnails).toEqual({
      compact: GateThumbnails.url('a', 'compact'),
      wide: GateThumbnails.url('a', 'wide'),
    });
  });

  it('reads only the artifacts of that workspace for the questions, as a push does', async () => {
    const { database } = AgentQuestionsDatabase.required(store);
    await database.system
      .update(agentQuestionTable)
      .set({ reportedBy: otherBench, needsYouItemId: null })
      .where(eq(agentQuestionTable.id, attached[other]?.questionId ?? ''));
    const artifacts = new DrizzleArtifacts({ database });

    const histories = await artifacts.historiesForQuestions({
      questionIds: questionIdsAsked(),
      workspaceId: viewing,
    });

    expect(histories.map(({ artifact }) => artifact.id)).toEqual([
      attached[viewing]?.artifactId,
    ]);
  });
});
