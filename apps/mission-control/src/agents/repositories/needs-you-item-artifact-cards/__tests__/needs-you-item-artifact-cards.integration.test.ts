import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { DrizzleNeedsYouItemArtifactCards } from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-cards.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { questionIds } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { ArtifactGateWorld } from '#src/questions/services/question-artifact-gate/__tests__/support/artifact-gate-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;
let world: ArtifactGateWorld;
let cards: DrizzleNeedsYouItemArtifactCards;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_artifact_cards',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

beforeEach(async () => {
  await store?.reset();
  if (store !== undefined) {
    world = ArtifactGateWorld.onPostgres(store);
    cards = new DrizzleNeedsYouItemArtifactCards({ database: store.database });
  }
});

describe.skipIf(databaseUrl === null)(
  'DrizzleNeedsYouItemArtifactCards',
  () => {
    it('opens a card once for an artifact, whether the first one is open or closed', async () => {
      const pending = await world.pending();
      await world.accept(pending);
      const { artifactId } = pending;
      const card = {
        workspaceId: foundingWorkspaceId,
        artifactId,
        userId: questionIds.ada,
      };

      const first = await cards.raise(card);
      const whileOpen = await cards.raise(card);
      await cards.closeForArtifacts({ ...card, artifactIds: [artifactId] });
      const afterClosing = await cards.raise(card);

      expect(first).toMatchObject({
        userId: questionIds.ada,
        workspaceId: foundingWorkspaceId,
        item: { kind: 'artifact_to_look_at', artifactId },
      });
      expect(whileOpen).toBeNull();
      expect(afterClosing).toBeNull();
    });

    it('answers each closed card with the person it was for, and closes only open cards', async () => {
      const pending = await world.pending();
      await world.accept(pending);
      await cards.raise({
        workspaceId: foundingWorkspaceId,
        artifactId: pending.artifactId,
        userId: questionIds.ada,
      });

      const closed = await cards.closeForArtifacts({
        workspaceId: foundingWorkspaceId,
        artifactIds: [pending.artifactId],
      });
      const closedAgain = await cards.closeForArtifacts({
        workspaceId: foundingWorkspaceId,
        artifactIds: [pending.artifactId],
      });

      expect(closed).toMatchObject([
        { userId: questionIds.ada, item: { resolvedAt: expect.any(String) } },
      ]);
      expect(closedAgain).toEqual([]);
    });

    it('answers a card that is not there as not found', async () => {
      const dismissal = await cards.dismiss({
        workspaceId: foundingWorkspaceId,
        id: crypto.randomUUID(),
        userId: questionIds.ada,
      });

      expect(dismissal).toEqual({ outcome: 'notFound' });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'The needs_you_item subject check for artifact cards',
  () => {
    it('refuses a card with no artifact and an agent row that names one', async () => {
      const pending = await world.pending();
      if (store === undefined) throw new TypeError('The database is open');
      const { system } = store.database;

      const withoutArtifact = system.insert(needsYouItemTable).values({
        workspaceId: foundingWorkspaceId,
        kind: 'artifact_to_look_at',
        ownerUserId: questionIds.ada,
      });
      const agentWithArtifact = system.insert(needsYouItemTable).values({
        workspaceId: foundingWorkspaceId,
        kind: 'needs_input',
        reportedBy: questionIds.studioMac,
        sessionId: 'session-cache',
        artifactId: pending.artifactId,
      });

      await expect(withoutArtifact).rejects.toMatchObject({
        cause: { constraint: 'needs_you_item_subject_check' },
      });
      await expect(agentWithArtifact).rejects.toMatchObject({
        cause: { constraint: 'needs_you_item_subject_check' },
      });
    });
  },
);
