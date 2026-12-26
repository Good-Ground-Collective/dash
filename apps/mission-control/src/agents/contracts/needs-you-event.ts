import { z } from 'zod';

import type { NeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';

/** `needs-you.opened` and `needs-you.resolved` for one person. The audience names the workspace the item belongs to, which the event's data never carries. */
export class NeedsYouEvent {
  static of(props: {
    type: 'needs-you.opened' | 'needs-you.resolved';
    userId: string;
    workspaceId: string;
    item: NeedsYouItem;
  }): LiveEvent {
    return {
      type: props.type,
      audience: {
        kind: 'person',
        userId: props.userId,
        workspaceId: props.workspaceId,
      },
      data: z.json().parse(props.item),
    };
  }
}
