import { z } from 'zod';

import type {
  ArtifactToLookAtNeedsYouItem,
  NeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import type {
  ArtifactCardChange,
  ArtifactCardDismissal,
} from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-card-results.ts';
import type { NeedsYouItemArtifactCards } from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-cards.ts';
import type { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** Where a card's title and workspace are read. Without `workspaces`, every artifact is in the founding workspace. */
export type ArtifactCardSource = Pick<InMemoryArtifacts, 'latest'> &
  Partial<Pick<InMemoryArtifacts, 'workspaces'>>;

const inMemoryArtifactCardItemsPropsSchema = z.object({
  items: z
    .custom<NeedsYouItem[]>()
    .describe(
      'The list shared with `InMemoryNeedsYouItems`, kept by reference.',
    ),
  workspaceIds: z
    .custom<Map<string, string>>()
    .default(() => new Map())
    .describe('The workspace of each item by id, shared likewise.'),
  artifacts: z.custom<ArtifactCardSource>().optional(),
});

/** The `artifact_to_look_at` items kept in a list shared with `InMemoryNeedsYouItems`, one for each artifact for good as the Drizzle repository keeps them. A card is titled by the artifact's newest version when `artifacts` is given, and has no thumbnail. */
export class InMemoryArtifactCardItems implements NeedsYouItemArtifactCards {
  private readonly owners = new Map<string, string>();
  private readonly items: NeedsYouItem[];
  private readonly workspaceIds: Map<string, string>;
  private readonly artifacts: ArtifactCardSource | undefined;

  constructor(props: z.input<typeof inMemoryArtifactCardItemsPropsSchema>) {
    const parsed = inMemoryArtifactCardItemsPropsSchema.parse(props);
    this.items = parsed.items;
    this.workspaceIds = parsed.workspaceIds;
    this.artifacts = parsed.artifacts;
  }

  /** Whether the item is a card raised for the person. */
  isFor(props: { id: string; userId: string }): boolean {
    return this.owners.get(props.id) === props.userId;
  }

  async raise(props: {
    artifactId: string;
    userId: string;
  }): Promise<ArtifactCardChange | null> {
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
    const workspaceId =
      this.artifacts?.workspaces?.of(props.artifactId) ?? foundingWorkspaceId;
    this.workspaceIds.set(item.id, workspaceId);
    return { userId: props.userId, workspaceId, item };
  }

  async closeForArtifacts(props: {
    artifactIds: string[];
  }): Promise<ArtifactCardChange[]> {
    return props.artifactIds.flatMap((artifactId) => {
      const card = this.cardOf(artifactId);
      const userId = card === undefined ? undefined : this.owners.get(card.id);
      if (card === undefined || card.resolvedAt !== null) return [];
      const workspaceId = this.workspaceIds.get(card.id);
      if (userId === undefined || workspaceId === undefined) return [];
      return [{ userId, workspaceId, item: this.close(card) }];
    });
  }

  async dismiss(props: {
    id: string;
    userId: string;
    workspaceId: string;
  }): Promise<ArtifactCardDismissal> {
    const card = this.items.find(
      (item): item is ArtifactToLookAtNeedsYouItem =>
        item.kind === 'artifact_to_look_at' && item.id === props.id,
    );
    if (
      card === undefined ||
      this.workspaceIds.get(card.id) !== props.workspaceId
    ) {
      return { outcome: 'notFound' };
    }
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
