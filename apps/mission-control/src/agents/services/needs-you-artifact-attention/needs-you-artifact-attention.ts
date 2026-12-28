import { z } from 'zod';

import {
  NeedsYouEvent,
  type NeedsYouLiveEvent,
} from '#src/agents/contracts/needs-you-event.ts';
import type { ArtifactToLookAtNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import {
  DrizzleNeedsYouItemArtifactCards,
  type NeedsYouItemArtifactCards,
} from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-cards.ts';
import type {
  ArtifactRecord,
  ArtifactVersionRecord,
} from '#src/artifacts/contracts/artifact-records.ts';
import type { Artifacts } from '#src/artifacts/repositories/artifacts/artifacts.ts';
import type { ArtifactVerdicts } from '#src/artifacts/services/artifact-verdicts/artifact-verdicts.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEventPublisher } from '#src/live/services/live-events/live-events.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const publishingNeedsYouArtifactAttentionPropsSchema = z.object({
  cards: z.custom<NeedsYouItemArtifactCards>(),
  artifacts: z.custom<Pick<Artifacts, 'questionIdsOf'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  liveEvents: z.custom<LiveEventPublisher<NeedsYouLiveEvent>>(),
});

/** Raises the artifacts agents make for their owner without asking anything about them as quiet cards in Needs you, and closes a card once a question shows its artifact. */
export interface NeedsYouArtifactAttention extends ArtifactVerdicts {
  /** Closes the open cards of the artifacts, and tells the people they were for. Artifacts with no open card change nothing. */
  close(props: { artifactIds: string[]; workspaceId: string }): Promise<void>;
}

/**
 * Opens a card for the owner of the account that made an artifact when a version of it is accepted
 * with audience `owner` and no question is attached to the artifact, and tells only that person's
 * open pages as it opens and closes. An artifact has one card for good: a version sent again, or a
 * newer one, never brings back a card that closed. The push bridge sends nothing for these cards.
 * A question can be attached while the card opens, so the attachment is read again after the card is
 * written; whichever of the two comes second closes the card. A version sent again closes a card
 * that is still open beside a question, which a failure between writing the card and reading the
 * attachment again can leave behind.
 */
export class PublishingNeedsYouArtifactAttention implements NeedsYouArtifactAttention {
  private readonly cards: NeedsYouItemArtifactCards;
  private readonly artifacts: Pick<Artifacts, 'questionIdsOf'>;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly liveEvents: LiveEventPublisher<NeedsYouLiveEvent>;

  constructor(
    props: z.input<typeof publishingNeedsYouArtifactAttentionPropsSchema>,
  ) {
    const parsed = publishingNeedsYouArtifactAttentionPropsSchema.parse(props);
    this.cards = parsed.cards;
    this.artifacts = parsed.artifacts;
    this.principals = parsed.principals;
    this.liveEvents = parsed.liveEvents;
  }

  async settled(props: {
    principalId: string;
    artifact: ArtifactRecord;
    version: ArtifactVersionRecord;
    redelivery?: boolean;
  }): Promise<void> {
    const { artifact, version } = props;
    if (version.status !== 'accepted' || version.audience !== 'owner') {
      return;
    }
    const principal = await this.principals.find({ id: props.principalId });
    if (principal === null) {
      return;
    }
    const { workspaceId } = principal;
    if (await this.isAsked(artifact.id)) {
      await this.close({ artifactIds: [artifact.id], workspaceId });
      return;
    }

    const raised = await this.cards.raise({
      artifactId: artifact.id,
      userId: principal.ownerUserId,
      workspaceId,
    });
    if (raised !== null) {
      this.publish({ type: 'needs-you.opened', ...raised });
    }

    if (await this.isAsked(artifact.id)) {
      await this.close({ artifactIds: [artifact.id], workspaceId });
    }
  }

  async close(props: {
    artifactIds: string[];
    workspaceId: string;
  }): Promise<void> {
    const closings = await this.cards.closeForArtifacts(props);
    for (const closing of closings) {
      this.publish({ type: 'needs-you.resolved', ...closing });
    }
  }

  private async isAsked(artifactId: string): Promise<boolean> {
    const questionIds = await this.artifacts.questionIdsOf({ artifactId });
    return questionIds.length > 0;
  }

  private publish(props: {
    type: 'needs-you.opened' | 'needs-you.resolved';
    userId: string;
    workspaceId: string;
    item: ArtifactToLookAtNeedsYouItem;
  }): void {
    this.liveEvents.publish(NeedsYouEvent.of(props));
  }

  /** Wires the attention from what the composition root already holds. Thumbnails on the cards are served from `thumbnailOrigin`. */
  static on(props: {
    database: Database;
    artifacts: Pick<Artifacts, 'questionIdsOf'>;
    principals: Pick<ServicePrincipalRepository, 'find'>;
    liveEvents: LiveEventPublisher<NeedsYouLiveEvent>;
    thumbnailOrigin: string | null;
  }): PublishingNeedsYouArtifactAttention {
    return new PublishingNeedsYouArtifactAttention({
      cards: new DrizzleNeedsYouItemArtifactCards({
        database: props.database,
        thumbnailOrigin: props.thumbnailOrigin,
      }),
      artifacts: props.artifacts,
      principals: props.principals,
      liveEvents: props.liveEvents,
    });
  }
}
