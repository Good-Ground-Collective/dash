import { z } from 'zod';

import {
  NeedsYouEvent,
  type NeedsYouLiveEvent,
} from '#src/agents/contracts/needs-you-event.ts';
import type { MentionNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import {
  DrizzleNeedsYouItemMentions,
  type NeedsYouItemMentions,
} from '#src/agents/repositories/needs-you-items/needs-you-item-mentions.ts';
import type { LiveEventPublisher } from '#src/live/services/live-events/live-events.ts';
import type {
  MentionAttention,
  MentionAttentionSubject,
} from '#src/mentions/services/mention-attention/mention-attention.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { MentionExcerpt } from '#src/mentions/services/mention-excerpt/mention-excerpt.ts';

const needsYouMentionAttentionPropsSchema = z.object({
  items: z.custom<NeedsYouItemMentions>(),
  liveEvents: z.custom<LiveEventPublisher<NeedsYouLiveEvent>>(),
});

/**
 * Raises the mentions that need a person through Needs you, so they are counted and listed
 * with everything else there, and tells only that person's open pages as they open, change
 * and resolve. The push bridge announces each one that opens.
 */
export class NeedsYouMentionAttention implements MentionAttention {
  private readonly items: NeedsYouItemMentions;
  private readonly liveEvents: LiveEventPublisher<NeedsYouLiveEvent>;

  constructor(props: z.input<typeof needsYouMentionAttentionPropsSchema>) {
    const parsed = needsYouMentionAttentionPropsSchema.parse(props);
    this.items = parsed.items;
    this.liveEvents = parsed.liveEvents;
  }

  async raise(props: {
    userId: string;
    workspaceId: string;
    mention: MentionAttentionSubject;
    urgency: number;
  }): Promise<void> {
    const { mention } = props;
    const change = await this.items.raise({
      userId: props.userId,
      workspaceId: props.workspaceId,
      mention: {
        provider: mention.provider,
        externalId: mention.externalId,
        author: mention.author,
        excerpt: MentionExcerpt.of(mention.text),
        url: mention.url,
        subject: mention.subject,
        urgency: props.urgency,
      },
    });
    if (change !== null) {
      this.publish({
        type: 'needs-you.opened',
        userId: props.userId,
        workspaceId: props.workspaceId,
        item: change.item,
      });
    }
  }

  async close(props: {
    userId: string;
    workspaceId: string;
    provider: string;
    externalId: string;
  }): Promise<void> {
    const resolved = await this.items.resolve(props);
    for (const item of resolved) {
      this.publish({ ...props, type: 'needs-you.resolved', item });
    }
  }

  private publish(props: {
    type: 'needs-you.opened' | 'needs-you.resolved';
    userId: string;
    workspaceId: string;
    item: MentionNeedsYouItem;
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
  }): NeedsYouMentionAttention {
    return new NeedsYouMentionAttention({
      items: new DrizzleNeedsYouItemMentions({ database: props.database }),
      liveEvents: props.liveEvents,
    });
  }
}
