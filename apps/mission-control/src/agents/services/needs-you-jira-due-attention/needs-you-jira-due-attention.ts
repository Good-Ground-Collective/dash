import type { DueWorkItem } from '@dash/integrations-core';
import { z } from 'zod';

import type { JiraDueNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { JiraDueAttention } from '#src/jira-due/services/jira-due-attention/jira-due-attention.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const needsYouJiraDueAttentionPropsSchema = z.object({
  items: z.custom<NeedsYouItemRepository>(),
  liveEvents: z.custom<LiveEvents>(),
});

/**
 * Raises a person's due Jira issues through Needs you and tells only that person's open pages
 * as they open, change and resolve. An issue whose due date or title changed is announced as
 * opened again, which replaces it in the list. The push bridge sends nothing for these items.
 */
export class NeedsYouJiraDueAttention implements JiraDueAttention {
  private readonly items: NeedsYouItemRepository;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof needsYouJiraDueAttentionPropsSchema>) {
    const parsed = needsYouJiraDueAttentionPropsSchema.parse(props);
    this.items = parsed.items;
    this.liveEvents = parsed.liveEvents;
  }

  async replace(props: {
    userId: string;
    connectionId: string;
    issues: readonly DueWorkItem[];
    resolveDueBefore: string | null;
  }): Promise<void> {
    const { opened, changed, resolved } = await this.items.replaceJiraDue({
      userId: props.userId,
      connectionId: props.connectionId,
      issues: props.issues.map(({ key, title, url, dueDate }) => ({
        key,
        summary: title,
        url,
        dueDate,
      })),
      resolveDueBefore: props.resolveDueBefore,
    });

    for (const item of [...opened, ...changed]) {
      this.publish({ type: 'needs-you.opened', userId: props.userId, item });
    }
    for (const item of resolved) {
      this.publish({ type: 'needs-you.resolved', userId: props.userId, item });
    }
  }

  private publish(props: {
    type: 'needs-you.opened' | 'needs-you.resolved';
    userId: string;
    item: JiraDueNeedsYouItem;
  }): void {
    this.liveEvents.publish({
      type: props.type,
      audience: { kind: 'person', userId: props.userId },
      data: z.json().parse(props.item),
    });
  }
}
