import { z } from 'zod';

import {
  NeedsYouEvent,
  type NeedsYouLiveEvent,
} from '#src/agents/contracts/needs-you-event.ts';
import type { MajorBreakNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import {
  DrizzleNeedsYouItemRepository,
  type NeedsYouItemRepository,
} from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type {
  BrokenWorkflow,
  OpenMajorBreak,
  WatchedWorkflow,
} from '#src/github-feed/contracts/major-break.ts';
import type { MajorBreakAttention } from '#src/github-feed/services/major-break-attention/major-break-attention.ts';
import type { LiveEventPublisher } from '#src/live/services/live-events/live-events.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const needsYouMajorBreakAttentionPropsSchema = z.object({
  items: z.custom<NeedsYouItemRepository>(),
  liveEvents: z.custom<LiveEventPublisher<NeedsYouLiveEvent>>(),
});

/**
 * Raises a person's broken workflows through Needs you and tells only that person's open
 * pages as they open and resolve. The push bridge sends a notification for each one that
 * opens, since a failing deploy is something a person should hear about when it happens.
 */
export class NeedsYouMajorBreakAttention implements MajorBreakAttention {
  private readonly items: NeedsYouItemRepository;
  private readonly liveEvents: LiveEventPublisher<NeedsYouLiveEvent>;

  constructor(props: z.input<typeof needsYouMajorBreakAttentionPropsSchema>) {
    const parsed = needsYouMajorBreakAttentionPropsSchema.parse(props);
    this.items = parsed.items;
    this.liveEvents = parsed.liveEvents;
  }

  async replace(props: {
    userId: string;
    connectionId: string;
    workspaceId: string;
    broken: readonly BrokenWorkflow[];
    isOver: (workflow: WatchedWorkflow) => boolean;
    idleBefore: Date;
  }): Promise<void> {
    const { opened, resolved } = await this.items.replaceMajorBreaks(props);

    for (const item of opened) {
      this.publish({ ...props, type: 'needs-you.opened', item });
    }
    for (const item of resolved) {
      this.publish({ ...props, type: 'needs-you.resolved', item });
    }
  }

  async open(props: {
    userId: string;
    workspaceId: string;
    connectionId: string;
  }): Promise<OpenMajorBreak[]> {
    const items = await this.items.openMajorBreaks(props);
    return items.map(({ workflow }) => ({
      repository: workflow.repository,
      workflow: workflow.name,
      branch: workflow.branch,
      runNumber: workflow.runNumber,
      runUrl: workflow.runUrl,
    }));
  }

  private publish(props: {
    type: 'needs-you.opened' | 'needs-you.resolved';
    userId: string;
    workspaceId: string;
    item: MajorBreakNeedsYouItem;
  }): void {
    this.liveEvents.publish(
      NeedsYouEvent.of({
        type: props.type,
        userId: props.userId,
        workspaceId: props.workspaceId,
        item: props.item,
      }),
    );
  }

  /** Wires the attention from what the composition root already holds. */
  static on(props: {
    database: Database;
    liveEvents: LiveEventPublisher<NeedsYouLiveEvent>;
  }): NeedsYouMajorBreakAttention {
    return new NeedsYouMajorBreakAttention({
      items: new DrizzleNeedsYouItemRepository({ database: props.database }),
      liveEvents: props.liveEvents,
    });
  }
}
