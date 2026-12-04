import { z } from 'zod';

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
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const needsYouMajorBreakAttentionPropsSchema = z.object({
  items: z.custom<NeedsYouItemRepository>(),
  liveEvents: z.custom<LiveEvents>(),
});

/**
 * Raises a person's broken workflows through Needs you and tells only that person's open
 * pages as they open and resolve. The push bridge sends a notification for each one that
 * opens, since a failing deploy is something a person should hear about when it happens.
 */
export class NeedsYouMajorBreakAttention implements MajorBreakAttention {
  private readonly items: NeedsYouItemRepository;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof needsYouMajorBreakAttentionPropsSchema>) {
    const parsed = needsYouMajorBreakAttentionPropsSchema.parse(props);
    this.items = parsed.items;
    this.liveEvents = parsed.liveEvents;
  }

  async replace(props: {
    userId: string;
    connectionId: string;
    broken: readonly BrokenWorkflow[];
    isOver: (workflow: WatchedWorkflow) => boolean;
    idleBefore: Date;
  }): Promise<void> {
    const { opened, resolved } = await this.items.replaceMajorBreaks(props);

    for (const item of opened) {
      this.publish({ type: 'needs-you.opened', userId: props.userId, item });
    }
    for (const item of resolved) {
      this.publish({ type: 'needs-you.resolved', userId: props.userId, item });
    }
  }

  async open(props: {
    userId: string;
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
    item: MajorBreakNeedsYouItem;
  }): void {
    this.liveEvents.publish({
      type: props.type,
      audience: { kind: 'person', userId: props.userId },
      data: z.json().parse(props.item),
    });
  }

  /** Wires the attention from what the composition root already holds. */
  static on(props: {
    database: Database;
    liveEvents: LiveEvents;
  }): NeedsYouMajorBreakAttention {
    return new NeedsYouMajorBreakAttention({
      items: new DrizzleNeedsYouItemRepository({ database: props.database }),
      liveEvents: props.liveEvents,
    });
  }
}
