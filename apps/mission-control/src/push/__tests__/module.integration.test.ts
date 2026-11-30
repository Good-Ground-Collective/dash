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

import { PushDeliveryFixture } from '#src/push/__tests__/support/push-delivery-fixture.ts';
import { graceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

const databaseUrl = inject('databaseUrl');
const fixture = new PushDeliveryFixture();
const laptop = 'https://push.example.com/send/laptop';
const phone = 'https://push.example.com/send/phone';
const graceLaptop = 'https://push.example.com/send/grace';

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.launch({
      databaseUrl,
      database: 'dash_test_push_delivery',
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

describe.skipIf(databaseUrl === null)(
  'Push delivery of Needs you items',
  () => {
    it('pushes an opened question once to each of the owner’s browsers', async () => {
      await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
      await fixture.subscribe({ userId: fixture.owner, endpoint: phone });
      await fixture.subscribe({ userId: graceId, endpoint: graceLaptop });

      await fixture.openQuestion('Which database should the migration target?');
      await fixture.untilPushed(2);

      expect(fixture.sender.endpointsPushed().toSorted()).toEqual(
        [laptop, phone].toSorted(),
      );
      expect(fixture.sender.sent[0]?.notification).toEqual({
        title: 'code-reviewer',
        body: 'Which database should the migration target?',
        url: 'https://dash.example.com/',
      });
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

      expect((await fixture.started()).length - startedBefore).toBe(1);
      expect(
        fixture.sender.sent.map(({ notification }) => notification.body),
      ).toEqual(['Ship it?', 'And now?']);
    });
  },
);
