import { z } from 'zod';

import type {
  ArtifactCardChange,
  ArtifactCardDismissal,
} from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-card-results.ts';
import type { NeedsYouItemArtifactCards } from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-cards.ts';

const linkingAfterRaisePropsSchema = z.object({
  real: z.custom<NeedsYouItemArtifactCards>(),
  link: z.custom<() => Promise<void>>(),
});

/** Cards that run `link` as soon as a card is written, as a question being linked to the artifact does while the card opens. */
export class LinkingAfterRaise implements NeedsYouItemArtifactCards {
  private readonly real: NeedsYouItemArtifactCards;
  private readonly link: () => Promise<void>;

  constructor(props: z.input<typeof linkingAfterRaisePropsSchema>) {
    const parsed = linkingAfterRaisePropsSchema.parse(props);
    this.real = parsed.real;
    this.link = parsed.link;
  }

  async raise(props: {
    artifactId: string;
    userId: string;
    workspaceId: string;
  }): Promise<ArtifactCardChange | null> {
    const raised = await this.real.raise(props);
    await this.link();
    return raised;
  }

  closeForArtifacts(props: {
    artifactIds: string[];
    workspaceId: string;
  }): Promise<ArtifactCardChange[]> {
    return this.real.closeForArtifacts(props);
  }

  dismiss(props: {
    id: string;
    userId: string;
    workspaceId: string;
  }): Promise<ArtifactCardDismissal> {
    return this.real.dismiss(props);
  }
}
