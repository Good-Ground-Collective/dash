import { z } from 'zod';

import type {
  AgentNeedsYouItem,
  ArtifactToLookAtNeedsYouItem,
} from '#src/agents/contracts/needs-you-item.ts';
import {
  NeedsYouEvent,
  type NeedsYouLiveEvent,
} from '#src/agents/contracts/needs-you-event.ts';
import { ActionRecipients } from '#src/agents/definitions/action-recipients/action-recipients.ts';
import {
  NeedsYouItemAskedError,
  NeedsYouItemNotFoundError,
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
  /** Lets any member of a workspace clear any agent item in it, including an item of a colleague's agent, and answers the item. A lost agent's item, the one the Agents page offers Dismiss on and Needs you does not count, is resolved for everyone as `dismissed`. A request the agent is waiting on (`needs_input`) is not resolved and no answer reaches the agent: it stays open on the bench and is only cleared from the Needs you of the member and of the agent's owner, on every device, unless a mailbox question is open on it, which stays listed. Dismissing an item already resolved or cleared answers it as it is, so a second device's tap is not an error. Publishes `needs-you.resolved` to the agent's owner, and to the member when that is someone else, when it clears the item, which for a dismissed request carries `resolvedAt` `null` and means it left their Needs you. Rejects with `NeedsYouItemNotFoundError` for an id that is neither an agent item of `workspaceId` nor an artifact to look at card there for the member, and `NeedsYouItemAskedError` for a request with an open mailbox question. An id that is the member's artifact to look at card closes it instead, and answers it with `resolvedAt` set, closed already or not. */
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
    const recipients = ActionRecipients.of({
      ownerUserId: principal?.ownerUserId,
      actorUserId: props.userId,
    });
    if (item.kind === 'needs_input') {
      return this.dismissRequest({
        item,
        recipients,
        workspaceId: props.workspaceId,
      });
    }

    const [dismissed] = await this.items.dismissStopped({
      id: item.id,
      workspaceId: props.workspaceId,
    });
    if (dismissed === undefined) {
      return item;
    }
    this.announce({
      item: dismissed,
      recipients,
      workspaceId: props.workspaceId,
    });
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
    if (dismissal.outcome === 'closed') {
      this.announce({
        item: dismissal.item,
        recipients: [props.userId],
        workspaceId: props.workspaceId,
      });
    }
    return dismissal.item;
  }

  private async dismissRequest(props: {
    item: AgentNeedsYouItem;
    recipients: string[];
    workspaceId: string;
  }): Promise<AgentNeedsYouItem> {
    const { item, recipients, workspaceId } = props;
    if (item.resolvedAt !== null) {
      return item;
    }
    const outcome = await this.items.dismissFor({
      id: item.id,
      userIds: recipients,
      workspaceId,
    });
    if (outcome === 'asked') {
      throw new NeedsYouItemAskedError();
    }
    if (outcome === 'recorded') {
      this.announce({ item, recipients, workspaceId });
    }
    return item;
  }

  private announce(props: {
    item: AgentNeedsYouItem | ArtifactToLookAtNeedsYouItem;
    recipients: string[];
    workspaceId: string;
  }): void {
    for (const userId of props.recipients) {
      this.liveEvents.publish(
        NeedsYouEvent.of({
          type: 'needs-you.resolved',
          userId,
          workspaceId: props.workspaceId,
          item: props.item,
        }),
      );
    }
  }
}
