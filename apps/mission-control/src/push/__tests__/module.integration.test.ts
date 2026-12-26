import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { DBOS } from '@dbos-inc/dbos-sdk';

import {
  NeedsYouEvents,
  reporterId,
} from '#src/push/__tests__/support/needs-you-events.ts';
import { PushDeliveryFixture } from '#src/push/__tests__/support/push-delivery-fixture.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { graceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

const databaseUrl = inject('databaseUrl');
const fixture = new PushDeliveryFixture();
const laptop = 'https://fcm.googleapis.com/fcm/send/send/laptop';
const phone = 'https://fcm.googleapis.com/fcm/send/send/phone';
const graceLaptop = 'https://fcm.googleapis.com/fcm/send/send/grace';

let pushedWhileStarting: string[] = [];

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
    await fixture.launch({
      databaseUrl,
      database: 'dash_test_push_delivery',
      whileStarting: () => {
        fixture.liveEvents.publish(
          NeedsYouEvents.opened({
            userId: fixture.owner,
            data: NeedsYouEvents.needsInput(),
          }),
        );
      },
    });
    await fixture.untilPushed(1);
    await fixture.untilSettled();
    pushedWhileStarting = fixture.sender.endpointsPushed();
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

describe.skipIf(databaseUrl === null)(
  'Push delivery of Needs you items',
  () => {
    it('pushes an opened question once to each of the owner’s browsers', async () => {
      await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
      await fixture.subscribe({ userId: fixture.owner, endpoint: phone });
      await fixture.subscribe({ userId: graceId, endpoint: graceLaptop });

      const item = await fixture.openQuestion(
        'Which database should the migration target?',
      );
      await fixture.untilPushed(2);

      expect(fixture.sender.endpointsPushed().toSorted()).toEqual(
        [laptop, phone].toSorted(),
      );
      expect(fixture.sender.sent[0]?.notification).toEqual({
        title: 'code-reviewer',
        body: 'Which database should the migration target?',
        url: `https://dash.example.com/agents?reportedBy=${reporterId}&session=session-1&needsYou=open`,
        category: 'NEEDS_YOU',
        itemId: item.id,
        kind: 'needs_input',
        threadId: `${reporterId}:session-1`,
        collapseId: item.id,
      });
    });

    it('never lists an iPhone when APNs is not configured', async () => {
      const warn = vi.spyOn(DBOS.logger, 'warn');
      await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
      await fixture.registerApns({
        userId: fixture.owner,
        apnsToken: 'a'.repeat(64),
      });

      await fixture.openQuestion('Ship it?');
      await fixture.untilPushed(1);
      await fixture.untilSettled();

      const warnings = warn.mock.calls.map(([message]) => String(message));
      warn.mockRestore();
      expect(warnings).not.toContainEqual(
        expect.stringContaining('APNs is not configured'),
      );
      expect(fixture.apnsSender.attempts).toEqual([]);
      expect(fixture.apnsRegistrations.rows).toHaveLength(1);
    });

    it('sends a question trimmed to fit', async () => {
      await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });

      await fixture.openQuestion('Should I continue? '.repeat(40));
      await fixture.untilPushed(1);

      const body = fixture.sender.sent[0]?.notification.body ?? '';
      expect(Array.from(body)).toHaveLength(140);
      expect(body.endsWith('…')).toBe(true);
    });

    it('deletes a subscription the push service reported gone, and still pushes to the rest', async () => {
      await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
      await fixture.subscribe({ userId: fixture.owner, endpoint: phone });
      fixture.sender.answerGone(laptop);

      await fixture.openQuestion('Ship it?');
      await fixture.untilPushed(1);
      await fixture.untilSettled();

      expect(fixture.sender.endpointsPushed()).toEqual([phone]);
      expect(fixture.subscriptions.endpointsOf(fixture.owner)).toEqual([phone]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'Push delivery of items other modules open',
  () => {
    it('pushes an item opened after the workflows are registered and before the queue is', () => {
      expect(pushedWhileStarting).toEqual([laptop]);
    });

    it('pushes an item opened inside a DBOS step', async () => {
      await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });

      await fixture.publishInStep(
        NeedsYouEvents.opened({
          userId: fixture.owner,
          data: {
            id: crypto.randomUUID(),
            kind: 'major_break',
            workflow: { repository: 'dash', name: 'Deploy' },
          },
        }),
      );
      await fixture.untilPushed(1);
      await fixture.untilSettled();

      expect(fixture.sender.sent).toMatchObject([
        { endpoint: laptop, notification: { body: 'dash · Deploy' } },
      ]);
    });

    it('pushes nothing for the stopped_responding item the real session watchdog opens', async () => {
      await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });

      await fixture.loseSession();
      await fixture.untilSettled();

      expect(fixture.sender.sent).toEqual([]);
    }, 30_000);

    it('pushes an item announced twice only once', async () => {
      await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
      const event = NeedsYouEvents.opened({
        userId: fixture.owner,
        data: NeedsYouEvents.needsInput(),
      });

      const startedBefore = (await fixture.started()).length;

      fixture.liveEvents.publish(event);
      fixture.liveEvents.publish(event);
      await fixture.untilPushed(1);
      await fixture.untilSettled();

      expect(fixture.sender.sent).toHaveLength(1);
      fixture.closeQuestion(crypto.randomUUID());
      await fixture.untilSettled();

      expect((await fixture.started()).length - startedBefore).toBe(1);
      expect(await fixture.startedClears()).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'Push delivery of permission asks',
  () => {
    it('pushes each permission ask on its own even when its item already went out', async () => {
      await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
      const itemId = crypto.randomUUID();
      const item = NeedsYouEvents.needsInput({ id: itemId });
      const asks = [crypto.randomUUID(), crypto.randomUUID()];

      fixture.liveEvents.publish(
        NeedsYouEvents.opened({ userId: fixture.owner, data: item }),
      );
      for (const questionId of [...asks, asks[0] ?? '']) {
        fixture.liveEvents.publish(
          NeedsYouEvents.opened({
            userId: fixture.owner,
            data: NeedsYouEvents.permissionAsk({
              questionId,
              item: { id: itemId },
            }),
          }),
        );
      }
      await fixture.untilPushed(3);
      await fixture.untilSettled();

      expect(fixture.sender.sent).toHaveLength(3);
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'Push delivery that goes wrong or is not due',
  () => {
    it('keeps a subscription whose push service keeps failing and never lets it block the others', async () => {
      await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
      await fixture.subscribe({ userId: fixture.owner, endpoint: phone });
      fixture.sender.answerFailure(laptop);

      await fixture.openQuestion('Ship it?');
      await fixture.untilPushed(1);
      await fixture.untilSettled();

      expect(fixture.sender.endpointsPushed()).toEqual([phone]);
      expect(
        fixture.sender.attempts.filter((url) => url === laptop),
      ).toHaveLength(3);
      expect(fixture.subscriptions.endpointsOf(fixture.owner)).toEqual([
        laptop,
        phone,
      ]);
    }, 30_000);

    it('sends a refused notification once, keeps its subscription and still pushes to the rest', async () => {
      await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
      await fixture.subscribe({ userId: fixture.owner, endpoint: phone });
      fixture.sender.answerRefused(laptop);

      await fixture.openQuestion('Ship it?');
      await fixture.untilPushed(1);
      await fixture.untilSettled();

      expect(fixture.sender.endpointsPushed()).toEqual([phone]);
      expect(
        fixture.sender.attempts.filter((url) => url === laptop),
      ).toHaveLength(1);
      expect(fixture.subscriptions.endpointsOf(fixture.owner)).toEqual([
        laptop,
        phone,
      ]);
    });

    it('sends nothing when the item is resolved', async () => {
      await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
      await fixture.openQuestion('Ship it?');
      await fixture.untilPushed(1);
      await fixture.untilSettled();
      const startedBefore = (await fixture.started()).length;

      await fixture.resolveQuestions();
      await fixture.openQuestion('And now?');
      await fixture.untilPushed(2);
      await fixture.untilSettled();

      fixture.closeQuestion(crypto.randomUUID());
      await fixture.untilSettled();

      expect((await fixture.started()).length - startedBefore).toBe(1);
      expect(await fixture.startedClears()).toEqual([]);
      expect(
        fixture.sender.sent.map(({ notification }) => notification.body),
      ).toEqual(['Ship it?', 'And now?']);
    });
  },
);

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
