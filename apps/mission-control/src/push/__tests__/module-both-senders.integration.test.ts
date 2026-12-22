import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { PushDeliveryFixture } from '#src/push/__tests__/support/push-delivery-fixture.ts';

const databaseUrl = inject('databaseUrl');
const laptop = 'https://fcm.googleapis.com/fcm/send/send/laptop';
const phone = 'a'.repeat(64);

describe.skipIf(databaseUrl === null)('Push delivery with both', () => {
  const fixture = new PushDeliveryFixture({ webPush: true, apns: true });

  beforeAll(async () => {
    if (databaseUrl !== null) {
      await fixture.launch({ databaseUrl, database: 'dash_test_push_targets' });
    }
  });
  afterAll(async () => fixture.stop());

  it('pushes once to each browser and each iPhone', async () => {
    fixture.begin();
    await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
    await fixture.registerApns({ userId: fixture.owner, apnsToken: phone });

    await fixture.openQuestion('Ship it?');
    await fixture.untilPushed(1);
    await fixture.untilApnsPushed(1);
    await fixture.untilSettled();

    expect(fixture.sender.endpointsPushed()).toEqual([laptop]);
    expect(fixture.apnsSender.tokensPushed()).toEqual([phone]);
  });

  it('sends a recorded target that has no kind as Web Push', async () => {
    fixture.begin();
    await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
    fixture.subscriptions.listWithoutKind();

    await fixture.openQuestion('Ship it?');
    await fixture.untilPushed(1);
    await fixture.untilSettled();

    expect(fixture.sender.endpointsPushed()).toEqual([laptop]);
    expect(fixture.apnsSender.attempts).toEqual([]);
  });
});
