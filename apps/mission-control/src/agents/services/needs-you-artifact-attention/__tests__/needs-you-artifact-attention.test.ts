import { beforeEach, describe, expect, it } from 'vitest';

import {
  ArtifactAttentionWorld,
  artifactId,
  ownerId,
  strangerId,
} from '#src/agents/services/needs-you-artifact-attention/__tests__/support/artifact-attention-world.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let world: ArtifactAttentionWorld;

beforeEach(() => {
  world = new ArtifactAttentionWorld();
});

describe('PublishingNeedsYouArtifactAttention opening a card', () => {
  it('opens one card for the owner of an accepted artifact made for them, and tells only them', async () => {
    await world.settle();

    expect(world.items).toMatchObject([
      {
        kind: 'artifact_to_look_at',
        artifactId,
        resolvedAt: null,
      },
    ]);
    expect(world.published).toMatchObject([
      {
        type: 'needs-you.opened',
        audience: { kind: 'person', userId: ownerId },
        data: { kind: 'artifact_to_look_at', artifactId },
      },
    ]);
  });

  it('is listed for the owner and nobody else', async () => {
    await world.settle();

    expect(
      await Promise.all(
        [ownerId, strangerId].map((userId) => world.listFor(userId)),
      ),
    ).toMatchObject([[{ kind: 'artifact_to_look_at' }], []]);
  });

  it.each([
    { reason: 'kept for the record', audience: 'record' as const },
    {
      reason: 'rejected',
      audience: 'owner' as const,
      status: 'rejected' as const,
    },
    {
      reason: 'still pending',
      audience: 'owner' as const,
      status: 'pending' as const,
    },
  ])('opens nothing for a version $reason', async ({ audience, ...rest }) => {
    await world.settle({ audience, ...rest });

    expect(world.items).toEqual([]);
    expect(world.published).toEqual([]);
  });

  it('opens nothing for an account nobody owns', async () => {
    await world.settle({ principalId: strangerId });

    expect(world.items).toEqual([]);
  });

  it('opens nothing when a question already shows the artifact', async () => {
    world.questions.attach('question-1');

    await world.settle();

    expect(world.items).toEqual([]);
    expect(world.published).toEqual([]);
  });
});

describe('PublishingNeedsYouArtifactAttention keeping one card', () => {
  it('keeps one card, and says nothing again, when the same version is sent again or a newer one arrives', async () => {
    await world.settle();
    await world.settle({ redelivery: true });
    await world.settle({ version: 2 });

    expect(world.items).toHaveLength(1);
    expect(world.published).toHaveLength(1);
  });

  it('does not bring back a card the owner dismissed', async () => {
    await world.settle();
    const [card] = world.items;
    await world.cards.dismiss({
      workspaceId: foundingWorkspaceId,
      id: card?.id ?? '',
      userId: ownerId,
    });

    await world.settle({ version: 2 });

    expect(await world.listFor(ownerId)).toEqual([]);
    expect(world.published).toHaveLength(1);
  });
});

const closing = {
  workspaceId: foundingWorkspaceId,
  artifactIds: [artifactId],
};

describe('PublishingNeedsYouArtifactAttention closing a card', () => {
  it('closes the open card when a question picks the artifact up, and tells the owner', async () => {
    await world.settle();

    await world.attention.close(closing);

    expect(await world.listFor(ownerId)).toEqual([]);
    expect(world.published).toMatchObject([
      { type: 'needs-you.opened' },
      {
        type: 'needs-you.resolved',
        audience: { kind: 'person', userId: ownerId },
        data: {
          kind: 'artifact_to_look_at',
          resolvedAt: expect.any(String),
        },
      },
    ]);
  });

  it('says nothing when the artifact has no open card', async () => {
    await world.attention.close(closing);

    expect(world.published).toEqual([]);
  });

  it('closes the card it just opened when a question was attached while it opened', async () => {
    world.questions.attachDuringSecondRead('question-1');

    await world.settle();

    expect(await world.listFor(ownerId)).toEqual([]);
    expect(world.published.map(({ type }) => type)).toEqual([
      'needs-you.opened',
      'needs-you.resolved',
    ]);
  });

  it('closes a card left open beside a question when the version is sent again, and tells the owner once', async () => {
    await world.settle();
    world.questions.attach('question-1');

    await world.settle({ redelivery: true });
    await world.settle({ redelivery: true });

    expect(await world.listFor(ownerId)).toEqual([]);
    expect(world.published.map(({ type }) => type)).toEqual([
      'needs-you.opened',
      'needs-you.resolved',
    ]);
  });

  it('closes a card that exists when a question is attached as the version is sent again', async () => {
    await world.settle();
    world.questions.attachDuringSecondRead('question-1');

    await world.settle({ redelivery: true });

    expect(await world.listFor(ownerId)).toEqual([]);
    expect(world.published.map(({ type }) => type)).toEqual([
      'needs-you.opened',
      'needs-you.resolved',
    ]);
  });

  it('says nothing when a question shows an artifact that has no open card', async () => {
    world.questions.attach('question-1');

    await world.settle({ redelivery: true });

    expect(world.published).toEqual([]);
  });
});
