import type { ArtifactToLookAtNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';

/** A card that closed, and the person it was for. */
export interface ArtifactCardClosing {
  userId: string;
  item: ArtifactToLookAtNeedsYouItem;
}

/** What a person's dismissing a card did: it `closed` now, was `already` closed, is not the person's, or does not exist. */
export type ArtifactCardDismissal =
  | { outcome: 'closed' | 'already'; item: ArtifactToLookAtNeedsYouItem }
  | { outcome: 'notYours' }
  | { outcome: 'notFound' };
