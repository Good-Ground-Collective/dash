import { z } from 'zod';

import type {
  ArtifactToLookAtNeedsYouItem,
  NeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import type {
  ArtifactCardClosing,
  ArtifactCardDismissal,
} from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-card-results.ts';
import type { NeedsYouItemArtifactCards } from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-cards.ts';
import type { Artifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';

const inMemoryArtifactCardItemsPropsSchema = z.object({
  items: z
    .custom<NeedsYouItem[]>()
    .describe(
      'The list shared with `InMemoryNeedsYouItems`, kept by reference.',
    ),
  artifacts: z.custom<Pick<Artifacts, 'latest'>>().optional(),
});

/** The `artifact_to_look_at` items kept in a list shared with `InMemoryNeedsYouItems`, one for each artifact for good as the Drizzle repository keeps them. A card is titled by the artifact's newest version when `artifacts` is given, and has no thumbnail. */
export class InMemoryArtifactCardItems implements NeedsYouItemArtifactCards {
  private readonly owners = new Map<string, string>();
  private readonly items: NeedsYouItem[];
  private readonly artifacts: Pick<Artifacts, 'latest'> | undefined;

  constructor(props: z.input<typeof inMemoryArtifactCardItemsPropsSchema>) {
    const parsed = inMemoryArtifactCardItemsPropsSchema.parse(props);
    this.items = parsed.items;
    this.artifacts = parsed.artifacts;
  }

  /** Whether the item is a card raised for the person. */
  isFor(props: { id: string; userId: string }): boolean {
    return this.owners.get(props.id) === props.userId;
  }

  async raise(props: {
    artifactId: string;
    userId: string;
  }): Promise<ArtifactToLookAtNeedsYouItem | null> {
    if (this.cardOf(props.artifactId) !== undefined) return null;

    const latest = await this.artifacts?.latest({
      artifactId: props.artifactId,
    });
    const item: ArtifactToLookAtNeedsYouItem = {
      id: crypto.randomUUID(),
      kind: 'artifact_to_look_at',
      artifactId: props.artifactId,
      title: latest?.title ?? 'Untitled artifact',
      thumbnailUrl: null,
      agentName: '',
      openedAt: new Date().toISOString(),
      resolvedAt: null,
    };
    this.items.push(item);
    this.owners.set(item.id, props.userId);
    return item;
  }

  async closeForArtifacts(props: {
    artifactIds: string[];
  }): Promise<ArtifactCardClosing[]> {
    return props.artifactIds.flatMap((artifactId) => {
      const card = this.cardOf(artifactId);
      const userId = card === undefined ? undefined : this.owners.get(card.id);
      if (card === undefined || card.resolvedAt !== null) return [];
      if (userId === undefined) return [];
      return [{ userId, item: this.close(card) }];
    });
  }

  async dismiss(props: {
    id: string;
    userId: string;
  }): Promise<ArtifactCardDismissal> {
    const card = this.items.find(
      (item): item is ArtifactToLookAtNeedsYouItem =>
        item.kind === 'artifact_to_look_at' && item.id === props.id,
    );
    if (card === undefined) return { outcome: 'notFound' };
    if (this.owners.get(card.id) !== props.userId) {
      return { outcome: 'notYours' };
    }
    if (card.resolvedAt !== null) return { outcome: 'already', item: card };

    return { outcome: 'closed', item: this.close(card) };
  }

  private cardOf(artifactId: string): ArtifactToLookAtNeedsYouItem | undefined {
    return this.items.find(
      (item): item is ArtifactToLookAtNeedsYouItem =>
        item.kind === 'artifact_to_look_at' && item.artifactId === artifactId,
    );
  }

  private close(
    card: ArtifactToLookAtNeedsYouItem,
  ): ArtifactToLookAtNeedsYouItem {
    const closed = { ...card, resolvedAt: new Date().toISOString() };
    this.items[this.items.indexOf(card)] = closed;
    return closed;
  }
}
