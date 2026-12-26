import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { PushDeliveryFixture } from '#src/push/__tests__/support/push-delivery-fixture.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const laptop = 'https://fcm.googleapis.com/fcm/send/send/laptop';
const phone = 'a'.repeat(64);
const otherPhone = 'b'.repeat(64);

const fixture = new PushDeliveryFixture({ webPush: false, apns: true });

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.launch({ databaseUrl, database: 'dash_test_push_apns_only' });
  }
});
afterAll(async () => fixture.stop());

describe.skipIf(databaseUrl === null)('Push delivery with APNs only', () => {
  it('pushes an opened question to the owner’s iPhones and keeps their browsers out of it', async () => {
    fixture.begin();
    await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
    await fixture.registerApns({ userId: fixture.owner, apnsToken: phone });

    await fixture.openQuestion('Which database should the migration target?');
    await fixture.untilApnsPushed(1);
    await fixture.untilSettled();

    expect(fixture.apnsSender.sent).toMatchObject([
      {
        apnsToken: phone,
        notification: {
          title: 'code-reviewer',
          body: 'Which database should the migration target?',
        },
      },
    ]);
    expect(fixture.sender.attempts).toEqual([]);
  });

  it('deletes only the registration APNs reported gone, and still pushes to the rest', async () => {
    fixture.begin();
    await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
    await fixture.registerApns({ userId: fixture.owner, apnsToken: phone });
    await fixture.registerApns({
      userId: fixture.owner,
      apnsToken: otherPhone,
    });
    fixture.apnsSender.answerGone(phone);

    await fixture.openQuestion('Ship it?');
    await fixture.untilApnsPushed(1);
    await fixture.untilSettled();

    expect(fixture.apnsSender.tokensPushed()).toEqual([otherPhone]);
    expect(
      fixture.apnsRegistrations.rows.map(({ apnsToken }) => apnsToken),
    ).toEqual([otherPhone]);
    expect(fixture.subscriptions.endpointsOf(fixture.owner)).toEqual([laptop]);
  });
});

describe.skipIf(databaseUrl === null)(
  'Push delivery with APNs refusing',
  () => {
    it('sends a refused notification once, keeps the registration and still pushes to the rest', async () => {
      fixture.begin();
      await fixture.registerApns({ userId: fixture.owner, apnsToken: phone });
      await fixture.registerApns({
        userId: fixture.owner,
        apnsToken: otherPhone,
      });
      fixture.apnsSender.answerRefused(phone);

      await fixture.openQuestion('Ship it?');
      await fixture.untilApnsPushed(1);
      await fixture.untilSettled();

      expect(fixture.apnsSender.tokensPushed()).toEqual([otherPhone]);
      expect(
        fixture.apnsSender.attempts.filter((token) => token === phone),
      ).toHaveLength(1);
      expect(fixture.apnsRegistrations.rows).toHaveLength(2);
    });
  },
);

describe.skipIf(databaseUrl === null)('Push delivery with APNs failing', () => {
  it('tries a failing registration three times, then keeps it and pushes to the rest', async () => {
    fixture.begin();
    await fixture.registerApns({ userId: fixture.owner, apnsToken: phone });
    await fixture.registerApns({
      userId: fixture.owner,
      apnsToken: otherPhone,
    });
    fixture.apnsSender.answerFailure(phone);

    await fixture.openQuestion('Ship it?');
    await fixture.untilApnsPushed(1);
    await fixture.untilSettled();

    expect(fixture.apnsSender.tokensPushed()).toEqual([otherPhone]);
    expect(
      fixture.apnsSender.attempts.filter((token) => token === phone),
    ).toHaveLength(3);
    expect(fixture.apnsRegistrations.rows).toHaveLength(2);
  }, 30_000);
});

describe.skipIf(databaseUrl === null)('Push clearing with APNs only', () => {
  it('clears the item and its question on the iPhones only, one clear per id', async () => {
    fixture.begin();
    await fixture.subscribe({ userId: fixture.owner, endpoint: laptop });
    await fixture.registerApns({ userId: fixture.owner, apnsToken: phone });
    await fixture.registerApns({
      userId: fixture.owner,
      apnsToken: otherPhone,
    });
    const item = await fixture.openQuestion('Ship it?');
    await fixture.untilApnsPushed(2);
    await fixture.untilSettled();
    const questionId = crypto.randomUUID();
    const startedBefore = (await fixture.startedClears()).length;

    await fixture.resolveQuestions();
    fixture.closeQuestion(questionId);
    fixture.closeQuestion(questionId);
    await fixture.untilApnsCleared(4);
    await fixture.untilSettled();

    expect(fixture.apnsSender.cleared).toEqual(
      expect.arrayContaining([
        { apnsToken: phone, collapseIds: [item.id] },
        { apnsToken: otherPhone, collapseIds: [item.id] },
        { apnsToken: phone, collapseIds: [questionId] },
        { apnsToken: otherPhone, collapseIds: [questionId] },
      ]),
    );
    expect((await fixture.startedClears()).length - startedBefore).toBe(2);
    expect(fixture.sender.attempts).toEqual([]);
  });

  it('does not send again for a repeated event', async () => {
    fixture.begin();
    await fixture.registerApns({ userId: fixture.owner, apnsToken: phone });
    const questionId = crypto.randomUUID();
    const startedBefore = (await fixture.startedClears()).length;

    fixture.closeQuestion(questionId);
    await fixture.untilApnsCleared(1);
    await fixture.untilSettled();
    fixture.closeQuestion(questionId);
    await fixture.untilSettled();

    expect((await fixture.startedClears()).length - startedBefore).toBe(1);
    expect(fixture.apnsSender.cleared).toHaveLength(1);
  });

  it('forgets a registration APNs reports gone when clearing', async () => {
    fixture.begin();
    await fixture.registerApns({ userId: fixture.owner, apnsToken: phone });
    await fixture.registerApns({
      userId: fixture.owner,
      apnsToken: otherPhone,
    });
    fixture.apnsSender.answerGone(phone);

    fixture.closeQuestion(crypto.randomUUID());
    await fixture.untilApnsCleared(1);
    await fixture.untilSettled();

    expect(
      fixture.apnsRegistrations.rows.map(({ apnsToken }) => apnsToken),
    ).toEqual([otherPhone]);
  });
});

describe.skipIf(databaseUrl === null)(
  'Push clearing for someone who left the workspace',
  () => {
    it('still clears a push delivered to them while they were a member', async () => {
      fixture.begin();
      await fixture.registerApns({ userId: fixture.owner, apnsToken: phone });
      const item = await fixture.openQuestion('Ship it?');
      await fixture.untilApnsPushed(1);
      await fixture.untilSettled();

      fixture.workspaces.removeMember({
        userId: fixture.owner,
        workspaceId: foundingWorkspaceId,
      });
      await fixture.resolveQuestions();
      await fixture.untilApnsCleared(1);

      expect(fixture.apnsSender.cleared).toEqual([
        { apnsToken: phone, collapseIds: [item.id] },
      ]);
    });
  },
);
