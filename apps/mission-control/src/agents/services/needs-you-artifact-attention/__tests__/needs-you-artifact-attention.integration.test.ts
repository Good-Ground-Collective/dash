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
import { z } from 'zod';

import { DrizzleNeedsYouItemArtifactCards } from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-cards.ts';
import { BulkArtifactCards } from '#src/agents/services/needs-you-artifact-attention/__tests__/support/bulk-artifact-cards.ts';
import { LinkingAfterRaise } from '#src/agents/services/needs-you-artifact-attention/__tests__/support/linking-after-raise.ts';
import { PublishingNeedsYouArtifactAttention } from '#src/agents/services/needs-you-artifact-attention/needs-you-artifact-attention.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { questionIds } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { AgentQuestionsDatabase } from '#src/questions/__tests__/support/agent-questions-database.ts';
import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { ArtifactGateWorld } from '#src/questions/services/question-artifact-gate/__tests__/support/artifact-gate-world.ts';
import { GateThumbnails } from '#src/questions/services/question-artifact-gate/__tests__/support/gate-thumbnails.ts';

const databaseUrl = inject('databaseUrl');
let store: AgentQuestionsDatabase | undefined;
let world: ArtifactGateWorld;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentQuestionsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_artifact_attention',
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
  }
});

describe.skipIf(databaseUrl === null)(
  'PublishingNeedsYouArtifactAttention on Postgres',
  () => {
    it('lists the card to the owner with exactly the fields the web app reads, and to nobody else', async () => {
      const pending = await world.pending({
        title: 'Login mockup',
        audience: 'owner',
      });
      await GateThumbnails.finish({ renders: world.renders, pending });

      await world.accept(pending);

      const card = {
        id: expect.any(String),
        kind: 'artifact_to_look_at',
        artifactId: pending.artifactId,
        title: 'Login mockup',
        thumbnailUrl: GateThumbnails.url('a', 'compact'),
        agentName: 'Studio Mac',
        openedAt: expect.stringMatching(/Z$/),
        resolvedAt: null,
      };
      expect(await world.items.listOpen({ userId: questionIds.ada })).toEqual([
        card,
      ]);
      expect(await world.items.listOpen({ userId: questionIds.grace })).toEqual(
        [],
      );
      expect(world.published).toEqual([
        expect.objectContaining({
          type: 'needs-you.opened',
          audience: { kind: 'person', userId: questionIds.ada },
          data: card,
        }),
      ]);
    });

    it('has no thumbnail until a render finished', async () => {
      const pending = await world.pending({ audience: 'owner' });

      await world.accept(pending);

      expect(await world.items.listOpen({ userId: questionIds.ada })).toEqual([
        expect.objectContaining({ thumbnailUrl: null }),
      ]);
    });

    it('opens nothing for an artifact kept for the record', async () => {
      const pending = await world.pending({ audience: 'record' });

      await world.accept(pending);

      expect(await world.items.listOpen({ userId: questionIds.ada })).toEqual(
        [],
      );
      expect(world.published).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'PublishingNeedsYouArtifactAttention on Postgres closing a card',
  () => {
    it('opens nothing for an artifact that a question already shows', async () => {
      const pending = await world.pending({ audience: 'owner' });
      await world.hold([pending]);

      await world.accept(pending);

      expect(await world.items.listOpen({ userId: questionIds.ada })).toEqual([
        expect.objectContaining({ kind: 'needs_input' }),
      ]);
    });

    it('closes the open card, and tells the owner, when a question later names the artifact', async () => {
      const pending = await world.pending({ audience: 'owner' });
      await world.accept(pending);
      const [card] = await world.items.listOpen({ userId: questionIds.ada });

      await world.hold([pending]);

      const listed = await world.items.listOpen({ userId: questionIds.ada });
      expect(listed.map(({ kind }) => kind)).toEqual(['needs_input']);
      expect(
        world.published.filter(({ type }) => type === 'needs-you.resolved'),
      ).toEqual([
        expect.objectContaining({
          audience: { kind: 'person', userId: questionIds.ada },
          data: { ...card, resolvedAt: expect.stringMatching(/Z$/) },
        }),
      ]);
    });

    it('is deleted with its artifact', async () => {
      const pending = await world.pending({ audience: 'owner' });
      await world.accept(pending);

      await store?.database.orm
        .delete(artifactTable)
        .where(eq(artifactTable.id, pending.artifactId));

      expect(await world.items.listOpen({ userId: questionIds.ada })).toEqual(
        [],
      );
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'PublishingNeedsYouArtifactAttention on Postgres keeping one card',
  () => {
    it('does not bring back a card the owner dismissed when the version is sent again or a newer one is accepted', async () => {
      const pending = await world.pending({ audience: 'owner' });
      await world.accept(pending);
      const [card] = await world.items.listOpen({ userId: questionIds.ada });
      await world.items.dismissArtifactCard({
        id: card?.id ?? '',
        userId: questionIds.ada,
      });

      await world.redeliver(pending);
      const newer = await world.revise(pending, {
        title: 'Login mockup v2',
        kind: 'html',
        audience: 'owner',
      });
      await world.accept(newer);

      expect(await world.items.listOpen({ userId: questionIds.ada })).toEqual(
        [],
      );
    });

    it('does not open a card again after a question closed it', async () => {
      const pending = await world.pending({ audience: 'owner' });
      await world.accept(pending);
      await world.hold([pending]);

      await world.redeliver(pending);

      expect(
        world.published
          .filter(
            ({ data }) =>
              z.object({ kind: z.string() }).safeParse(data).data?.kind ===
              'artifact_to_look_at',
          )
          .map(({ type }) => type),
      ).toEqual(['needs-you.opened', 'needs-you.resolved']);
    });

    it('lets only the owner dismiss the card', async () => {
      const pending = await world.pending({ audience: 'owner' });
      await world.accept(pending);
      const [card] = await world.items.listOpen({ userId: questionIds.ada });

      const stranger = await world.items.dismissArtifactCard({
        id: card?.id ?? '',
        userId: questionIds.grace,
      });
      const owner = await world.items.dismissArtifactCard({
        id: card?.id ?? '',
        userId: questionIds.ada,
      });
      const again = await world.items.dismissArtifactCard({
        id: card?.id ?? '',
        userId: questionIds.ada,
      });

      expect(stranger).toEqual({ outcome: 'notYours' });
      expect(owner).toEqual({
        outcome: 'closed',
        item: { ...card, resolvedAt: expect.stringMatching(/Z$/) },
      });
      expect(again).toMatchObject({ outcome: 'already' });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'PublishingNeedsYouArtifactAttention on Postgres while a question is linked',
  () => {
    it('closes the card it opened when the renderer accepts a version while a question is being linked to the artifact', async () => {
      const pending = await world.pending({ audience: 'owner' });
      const message = ArtifactMailboxFixtures.question({
        artifactIds: [pending.artifactId],
      });
      await world.intake.intake({
        principalId: world.principalId,
        message,
        hold: true,
      });
      if (store === undefined) throw new TypeError('The database is open');
      const { database } = store;
      const liveEvents = new InProcessLiveEvents();
      const published: string[] = [];
      liveEvents.subscribe((event) => published.push(event.type));
      const attention = new PublishingNeedsYouArtifactAttention({
        cards: new LinkingAfterRaise({
          real: new DrizzleNeedsYouItemArtifactCards({
            database: database,
          }),
          link: () =>
            world.artifacts
              .linkQuestion({
                principalId: world.principalId,
                artifactIds: [pending.artifactId],
                questionId: message.id,
              })
              .then(() => undefined),
        }),
        artifacts: world.artifacts,
        principals: new DrizzleServicePrincipalRepository({
          database: database,
        }),
        liveEvents,
      });
      await world.artifacts.markAccepted({ versionId: pending.versionId });
      const artifact = await world.snapshot(pending);
      const version = await world.artifacts.latest({
        artifactId: pending.artifactId,
      });
      if (version === null) throw new TypeError('The version was recorded');

      await attention.settled({
        principalId: world.principalId,
        artifact,
        version,
      });

      expect(await world.items.listOpen({ userId: questionIds.ada })).toEqual(
        [],
      );
      expect(published).toEqual(['needs-you.opened', 'needs-you.resolved']);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'PublishingNeedsYouArtifactAttention on Postgres with many cards',
  () => {
    it('keeps a question in the list however many cards open after it', async () => {
      const asked = await world.pending();
      await world.hold([asked]);
      await world.accept(asked);
      const [question] = await world.items.listOpen({
        userId: questionIds.ada,
      });
      if (question === undefined) throw new TypeError('The question is open');
      await world.accept(await world.pending({ audience: 'owner' }));
      if (store === undefined) throw new TypeError('The database is open');
      await new BulkArtifactCards({
        database: store.database,
        principalId: world.principalId,
        ownerUserId: questionIds.ada,
      }).open({ count: 100, after: new Date(question.openedAt) });

      const items = await world.items.listOpen({ userId: questionIds.ada });

      expect(items.filter(({ kind }) => kind === 'needs_input')).toHaveLength(
        1,
      );
      expect(
        items.filter(({ kind }) => kind === 'artifact_to_look_at'),
      ).toHaveLength(100);
    });
  },
);
