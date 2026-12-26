import { describe, expect, it } from 'vitest';

import { MembershipListenersFailedError } from '#src/workspaces/errors.ts';
import { InProcessMembershipChanges } from '#src/workspaces/services/membership-changes/membership-changes.ts';

const departure = { workspaceId: crypto.randomUUID(), userIds: ['ada'] };

describe('InProcessMembershipChanges', () => {
  it('runs every listener even when one fails, then reports the failure', async () => {
    const changes = new InProcessMembershipChanges();
    const heard: string[] = [];
    changes.onDeparture(async () =>
      Promise.reject(new TypeError('tasks unavailable')),
    );
    changes.onDeparture(async ({ userIds }) => {
      heard.push(...userIds);
    });

    await expect(changes.departed(departure)).rejects.toThrow(
      MembershipListenersFailedError,
    );
    expect(heard).toEqual(['ada']);
  });
});
