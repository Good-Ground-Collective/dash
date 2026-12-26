import { describe, expect, it } from 'vitest';

import { NeedsYouEvent } from '#src/agents/contracts/needs-you-event.ts';
import { NeedsYouEvents } from '#src/push/__tests__/support/needs-you-events.ts';

describe('NeedsYouEvent', () => {
  it.each(['needs-you.opened', 'needs-you.resolved'] as const)(
    'names the workspace of a %s item on the audience, not in its data',
    (type) => {
      const userId = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c0001';
      const workspaceId = '5d6b5b1c-0000-4c1a-9a51-2f1f6a3c00aa';
      const item = NeedsYouEvents.item({ id: 'item-1' });

      const event = NeedsYouEvent.of({ type, userId, workspaceId, item });

      expect(event).toEqual({
        type,
        audience: { kind: 'person', userId, workspaceId },
        data: item,
      });
    },
  );
});
