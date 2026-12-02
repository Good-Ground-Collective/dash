import { z } from 'zod';

import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import {
  NeedsYouItemNotDismissableError,
  NeedsYouItemNotFoundError,
  NeedsYouItemNotYoursError,
} from '#src/agents/errors.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const publishingNeedsYouDismissalPropsSchema = z.object({
  items: z.custom<NeedsYouItemRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  liveEvents: z.custom<LiveEvents>(),
});

export interface NeedsYouDismissal {
  /** Clears a lost agent's item for good, the one the Agents page offers Dismiss on and Needs you does not count, for the person whose service account reported the session, and answers it resolved. Dismissing an item already resolved answers it as it is, so a second device's tap is not an error. Publishes `needs-you.resolved` to the owner when it resolves the item. Rejects with `NeedsYouItemNotFoundError` for an id that is no agent item, `NeedsYouItemNotYoursError` for anyone but the owner, and `NeedsYouItemNotDismissableError` for an item whose agent is waiting on an answer. */
  dismiss(props: { id: string; userId: string }): Promise<AgentNeedsYouItem>;
}

export class PublishingNeedsYouDismissal implements NeedsYouDismissal {
  private readonly items: NeedsYouItemRepository;
  private readonly principals: Pick<ServicePrincipalRepository, 'find'>;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof publishingNeedsYouDismissalPropsSchema>) {
    const parsed = publishingNeedsYouDismissalPropsSchema.parse(props);
    this.items = parsed.items;
    this.principals = parsed.principals;
    this.liveEvents = parsed.liveEvents;
  }

  async dismiss(props: {
    id: string;
    userId: string;
  }): Promise<AgentNeedsYouItem> {
    const item = await this.items.findAgentItem({ id: props.id });
    if (item === null) {
      throw new NeedsYouItemNotFoundError();
    }

    const principal = await this.principals.find({ id: item.reportedBy });
    if (principal?.ownerUserId !== props.userId) {
      throw new NeedsYouItemNotYoursError();
    }
    if (item.kind !== 'stopped_responding') {
      throw new NeedsYouItemNotDismissableError();
    }

    const [dismissed] = await this.items.dismissStopped({ id: item.id });
    if (dismissed === undefined) {
      return item;
    }

    this.liveEvents.publish({
      type: 'needs-you.resolved',
      audience: { kind: 'person', userId: props.userId },
      data: z.json().parse(dismissed),
    });
    return dismissed;
  }
}
