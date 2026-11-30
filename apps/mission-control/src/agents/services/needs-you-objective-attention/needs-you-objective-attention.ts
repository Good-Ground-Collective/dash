import { z } from 'zod';

import type { ObjectiveNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ObjectiveAttention } from '#src/objectives/services/objective-attention/objective-attention.ts';

const needsYouObjectiveAttentionPropsSchema = z.object({
  items: z.custom<NeedsYouItemRepository>(),
  liveEvents: z.custom<LiveEvents>(),
});

/** Asks a person about an orphaned objective through Needs you, and tells only that person's open pages when it opens and when it resolves. */
export class NeedsYouObjectiveAttention implements ObjectiveAttention {
  private readonly items: NeedsYouItemRepository;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof needsYouObjectiveAttentionPropsSchema>) {
    const parsed = needsYouObjectiveAttentionPropsSchema.parse(props);
    this.items = parsed.items;
    this.liveEvents = parsed.liveEvents;
  }

  async raise(props: {
    userId: string;
    nodeId: string;
    title: string | null;
  }): Promise<void> {
    const item = await this.items.openForObjective(props);
    if (item !== null) {
      this.publish({ type: 'needs-you.opened', userId: props.userId, item });
    }
  }

  async clear(props: { userId: string; nodeId: string }): Promise<void> {
    const resolved = await this.items.resolveForObjective(props);
    for (const item of resolved) {
      this.publish({ type: 'needs-you.resolved', userId: props.userId, item });
    }
  }

  private publish(props: {
    type: 'needs-you.opened' | 'needs-you.resolved';
    userId: string;
    item: ObjectiveNeedsYouItem;
  }): void {
    this.liveEvents.publish({
      type: props.type,
      audience: { kind: 'person', userId: props.userId },
      data: z.json().parse(props.item),
    });
  }
}
