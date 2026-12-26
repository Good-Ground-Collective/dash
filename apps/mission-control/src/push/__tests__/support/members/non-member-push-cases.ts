import { expect, it } from 'vitest';

import { NeedsYouEvents } from '#src/push/__tests__/support/needs-you-events.ts';
import type { PushDeliveryFixture } from '#src/push/__tests__/support/push-delivery-fixture.ts';

const strangeWorkspaceId = 'e0000000-0000-4000-8000-0000000000a2';
const leftWorkspaceId = 'e0000000-0000-4000-8000-0000000000a3';

/** Push delivery to someone who is not a member of the item’s workspace, never was or has left. */
export class NonMemberPushCases {
  static define(props: {
    fixture: PushDeliveryFixture;
    endpoint: string;
  }): void {
    it.each([
      ['is not a member of', strangeWorkspaceId],
      ['has left', leftWorkspaceId],
    ])(
      'pushes nothing for an item of a workspace its person %s',
      async (_standing, workspaceId) => {
        const { fixture, endpoint } = props;
        const userId = fixture.owner;
        await fixture.subscribe({ userId, endpoint });
        if (workspaceId === leftWorkspaceId) {
          await fixture.workspaces.addMember({
            userId,
            workspaceId,
            role: 'member',
          });
          fixture.workspaces.removeMember({ userId, workspaceId });
        }
        const itemId = crypto.randomUUID();

        fixture.liveEvents.publish(
          NeedsYouEvents.opened({
            userId,
            workspaceId,
            data: NeedsYouEvents.needsInput({ id: itemId }),
          }),
        );
        await fixture.untilDeliveryRan(itemId);

        expect(fixture.sender.attempts).toEqual([]);
      },
    );
  }
}
