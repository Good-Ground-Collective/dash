import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { PushDatabase } from '#src/push/__tests__/support/push-database.ts';

const databaseUrl = inject('databaseUrl');
let store: PushDatabase | undefined;

const first = 'https://fcm.googleapis.com/fcm/send/send/first';
const second = 'https://fcm.googleapis.com/fcm/send/send/second';
const keys = { p256dh: 'p256dh-key', auth: 'auth-secret' };

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await PushDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_push_subscriptions',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzlePushSubscriptionRepository',
  () => {
    it('lists a person’s browsers oldest first, and no one else’s', async () => {
      const { subscriptions } = PushDatabase.required(store);
      await subscriptions.save({ userId: adaId, endpoint: first, ...keys });
      await subscriptions.save({ userId: adaId, endpoint: second, ...keys });
      await subscriptions.save({
        userId: graceId,
        endpoint: 'https://fcm.googleapis.com/fcm/send/send/grace',
        ...keys,
      });

      const listed = await subscriptions.listForUser({ userId: adaId });

      expect(listed.map(({ endpoint }) => endpoint)).toEqual([first, second]);
      expect(listed[0]).toMatchObject({ ...keys });
    });

    it('keeps one row per browser and takes the newest keys', async () => {
      const { subscriptions } = PushDatabase.required(store);
      await subscriptions.save({ userId: adaId, endpoint: first, ...keys });

      await subscriptions.save({
        userId: adaId,
        endpoint: first,
        p256dh: 'new-p256dh',
        auth: 'new-auth',
      });

      await expect(
        subscriptions.listForUser({ userId: adaId }),
      ).resolves.toMatchObject([{ p256dh: 'new-p256dh', auth: 'new-auth' }]);
    });

    it('moves a browser to the next person who subscribes from it', async () => {
      const { subscriptions } = PushDatabase.required(store);
      await subscriptions.save({ userId: adaId, endpoint: first, ...keys });

      await subscriptions.save({ userId: graceId, endpoint: first, ...keys });

      await expect(
        subscriptions.listForUser({ userId: adaId }),
      ).resolves.toEqual([]);
      await expect(
        subscriptions.listForUser({ userId: graceId }),
      ).resolves.toHaveLength(1);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzlePushSubscriptionRepository deletes',
  () => {
    it('deletes only the caller’s own browser by endpoint', async () => {
      const { subscriptions } = PushDatabase.required(store);
      await subscriptions.save({ userId: adaId, endpoint: first, ...keys });

      await subscriptions.deleteOwn({ userId: graceId, endpoint: first });
      await expect(
        subscriptions.listForUser({ userId: adaId }),
      ).resolves.toHaveLength(1);

      await subscriptions.deleteOwn({ userId: adaId, endpoint: first });
      await expect(
        subscriptions.listForUser({ userId: adaId }),
      ).resolves.toEqual([]);
    });

    it('deletes a subscription by id', async () => {
      const { subscriptions } = PushDatabase.required(store);
      await subscriptions.save({ userId: adaId, endpoint: first, ...keys });
      await subscriptions.save({ userId: adaId, endpoint: second, ...keys });
      const [gone] = await subscriptions.listForUser({ userId: adaId });

      await subscriptions.deleteById({ id: gone?.id ?? '' });

      const remaining = await subscriptions.listForUser({ userId: adaId });
      expect(remaining.map(({ endpoint }) => endpoint)).toEqual([second]);
    });

    it('deletes a person’s browsers with the person', async () => {
      const { subscriptions, database } = PushDatabase.required(store);
      await subscriptions.save({ userId: adaId, endpoint: first, ...keys });

      await database.system.delete(userTable).where(eq(userTable.id, adaId));

      await expect(
        subscriptions.listForUser({ userId: adaId }),
      ).resolves.toEqual([]);
    });
  },
);
