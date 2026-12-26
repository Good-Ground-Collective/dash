import { z } from 'zod';

import type {
  AgentNeedsYouItem,
  ArtifactToLookAtNeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import {
  NeedsYouEvent,
  type NeedsYouLiveEvent,
} from '#src/agents/contracts/needs-you-event.ts';
import {
  NeedsYouItemAskedError,
  NeedsYouItemNotFoundError,
  NeedsYouItemNotYoursError,
} from '#src/agents/errors.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEventPublisher } from '#src/live/services/live-events/live-events.ts';

const publishingNeedsYouDismissalPropsSchema = z.object({
  items: z.custom<NeedsYouItemRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  liveEvents: z.custom<LiveEventPublisher<NeedsYouLiveEvent>>(),
});

export interface NeedsYouDismissal {
  /** Clears an agent item of the member's workspace for the person whose service account reported the session, and answers it. A lost agent's item, the one the Agents page offers Dismiss on and Needs you does not count, is resolved for good as `dismissed`. A request the agent is waiting on (`needs_input`) is not resolved and no answer reaches the agent: it stays open on the bench and is only cleared from the owner's Needs you, on every device, unless a mailbox question is open on it, which stays listed. Dismissing an item already resolved or cleared answers it as it is, so a second device's tap is not an error. Publishes `needs-you.resolved` to the owner when it clears the item, which for a dismissed request carries `resolvedAt` `null` and means it left the owner's Needs you. Rejects with `NeedsYouItemNotFoundError` for an id that is neither an agent item nor an artifact to look at card of `workspaceId`, `NeedsYouItemNotYoursError` for anyone but the owner, and `NeedsYouItemAskedError` for a request with an open mailbox question. An id that is an artifact to look at card closes that card for the person it is for instead, and answers it with `resolvedAt` set, closed already or not; it rejects with `NeedsYouItemNotYoursError` for anyone else. */
  dismiss(props: {
    id: string;
    userId: string;
    workspaceId: string;
  }): Promise<AgentNeedsYouItem | ArtifactToLookAtNeedsYouItem>;
}

export class PublishingNeedsYouDismissal implements NeedsYouDismissal {
  private readonly items: NeedsYouItemRepository;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly liveEvents: LiveEventPublisher<NeedsYouLiveEvent>;

  constructor(props: z.input<typeof publishingNeedsYouDismissalPropsSchema>) {
    const parsed = publishingNeedsYouDismissalPropsSchema.parse(props);
    this.items = parsed.items;
    this.principals = parsed.principals;
    this.liveEvents = parsed.liveEvents;
  }

  async dismiss(props: {
    id: string;
    userId: string;
    workspaceId: string;
  }): Promise<AgentNeedsYouItem | ArtifactToLookAtNeedsYouItem> {
    const item = await this.items.findAgentItem({
      id: props.id,
      workspaceId: props.workspaceId,
    });
    if (item === null) {
      return this.dismissArtifactCard(props);
    }

    const principal = await this.principals.find({ id: item.reportedBy });
    if (principal?.ownerUserId !== props.userId) {
      throw new NeedsYouItemNotYoursError();
    }
    if (item.kind === 'needs_input') {
      return this.dismissRequest({ ...props, item });
    }

    const [dismissed] = await this.items.dismissStopped({ id: item.id });
    if (dismissed === undefined) {
      return item;
    }
    this.announce({ ...props, item: dismissed });
    return dismissed;
  }

  private async dismissArtifactCard(props: {
    id: string;
    userId: string;
    workspaceId: string;
  }): Promise<ArtifactToLookAtNeedsYouItem> {
    const dismissal = await this.items.dismissArtifactCard(props);
    if (dismissal.outcome === 'notFound') {
      throw new NeedsYouItemNotFoundError();
    }
    if (dismissal.outcome === 'notYours') {
      throw new NeedsYouItemNotYoursError();
    }
    if (dismissal.outcome === 'closed') {
      this.announce({ ...props, item: dismissal.item });
    }
    return dismissal.item;
  }

  private async dismissRequest(props: {
    item: AgentNeedsYouItem;
    userId: string;
    workspaceId: string;
  }): Promise<AgentNeedsYouItem> {
    const { item, userId, workspaceId } = props;
    if (item.resolvedAt !== null) {
      return item;
    }
    const outcome = await this.items.dismissFor({ id: item.id, userId });
    if (outcome === 'asked') {
      throw new NeedsYouItemAskedError();
    }
    if (outcome === 'recorded') {
      this.announce({ item, userId, workspaceId });
    }
    return item;
  }

  private announce(props: {
    item: AgentNeedsYouItem | ArtifactToLookAtNeedsYouItem;
    userId: string;
    workspaceId: string;
  }): void {
    this.liveEvents.publish(
      NeedsYouEvent.of({
        type: 'needs-you.resolved',
        userId: props.userId,
        workspaceId: props.workspaceId,
        item: props.item,
      }),
    );
  }
}
