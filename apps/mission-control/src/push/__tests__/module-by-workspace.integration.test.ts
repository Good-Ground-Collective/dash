import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { NeedsYouEvents } from '#src/push/__tests__/support/needs-you-events.ts';
import { PushDeliveryFixture } from '#src/push/__tests__/support/push-delivery-fixture.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const fixture = new PushDeliveryFixture();
const laptop = 'https://fcm.googleapis.com/fcm/send/send/laptop';

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.launch({
      databaseUrl,
      database: 'dash_test_push_by_workspace',
    });
  }
});

beforeEach(() => {
  fixture.begin();
});

afterEach(async () => {
  if (databaseUrl !== null) {
    await fixture.untilSettled();
  }
});

afterAll(async () => {
  await fixture.stop();
});

describe.skipIf(databaseUrl === null)('Push delivery by workspace', () => {
  const joined = 'e0000000-0000-4000-8000-0000000000a1';
  const stranger = 'e0000000-0000-4000-8000-0000000000a2';

  function opened(workspaceId: string, itemId: string = crypto.randomUUID()) {
    return NeedsYouEvents.opened({
      userId: fixture.owner,
      data: NeedsYouEvents.needsInput({ id: itemId }),
      workspaceId,
    });
  }

  it('pushes nothing for an item of a workspace its person is not a member of', async () => {
    await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
    const itemId = crypto.randomUUID();

    fixture.liveEvents.publish(opened(stranger, itemId));
    await fixture.untilDeliveryRan(itemId);

    expect(fixture.sender.attempts).toEqual([]);
  });

  it('pushes nothing to someone removed from the item’s workspace', async () => {
    await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
    const left = 'e0000000-0000-4000-8000-0000000000a3';
    const membership = { workspaceId: left, userId: fixture.owner };
    await fixture.workspaces.addMember({ ...membership, role: 'member' });
    fixture.workspaces.removeMember(membership);
    const itemId = crypto.randomUUID();

    fixture.liveEvents.publish(opened(left, itemId));
    await fixture.untilDeliveryRan(itemId);

    expect(fixture.sender.attempts).toEqual([]);
  });

  it('pushes nothing for an item naming no workspace, since it cannot tell who may see it', async () => {
    await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
    const laterItemId = crypto.randomUUID();

    fixture.liveEvents.publish({
      type: 'needs-you.opened',
      audience: { kind: 'person', userId: fixture.owner },
      data: NeedsYouEvents.needsInput(),
    });
    fixture.liveEvents.publish(opened(foundingWorkspaceId, laterItemId));
    await fixture.untilDeliveryRan(laterItemId);

    expect(
      fixture.sender.sent.map(({ notification }) => notification.itemId),
    ).toEqual([laterItemId]);
  });

  it('pushes the items of both workspaces to a member of two', async () => {
    await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
    await fixture.workspaces.addMember({
      workspaceId: joined,
      userId: fixture.owner,
      role: 'member',
    });

    fixture.liveEvents.publish(opened(foundingWorkspaceId));
    fixture.liveEvents.publish(opened(joined));
    await fixture.untilPushed(2);
    await fixture.untilSettled();

    expect(fixture.sender.endpointsPushed()).toEqual([laptop, laptop]);
    fixture.workspaces.removeMember({
      workspaceId: joined,
      userId: fixture.owner,
    });
  });
});
