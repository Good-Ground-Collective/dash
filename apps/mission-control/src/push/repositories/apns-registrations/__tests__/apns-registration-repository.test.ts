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

import { deviceTokenTable } from '#src/auth/repositories/device-tokens/device-tokens-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { PushDatabase } from '#src/push/__tests__/support/push-database.ts';
import {
  adaPhoneId,
  gracePhoneId,
} from '#src/push/__tests__/support/push-ids.ts';
import { apnsRegistrationTable } from '#src/push/repositories/apns-registrations/apns-registrations-table.ts';

const databaseUrl = inject('databaseUrl');
let store: PushDatabase | undefined;

const first = 'a'.repeat(64);
const second = 'b'.repeat(64);

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await PushDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_apns_registrations',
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
  'DrizzleApnsRegistrationRepository saves',
  () => {
    it('keeps one row per device and takes the newest token and environment', async () => {
      const { apnsRegistrations } = PushDatabase.required(store);
      await apnsRegistrations.save({
        deviceTokenId: adaPhoneId,
        userId: adaId,
        apnsToken: first,
        environment: 'sandbox',
      });

      await apnsRegistrations.save({
        deviceTokenId: adaPhoneId,
        userId: adaId,
        apnsToken: second,
        environment: 'production',
      });

      await expect(
        apnsRegistrations.listForUser({ userId: adaId }),
      ).resolves.toMatchObject([
        { apnsToken: second, environment: 'production' },
      ]);
    });

    it('moves a token to the device that registers it next', async () => {
      const { apnsRegistrations } = PushDatabase.required(store);
      await apnsRegistrations.save({
        deviceTokenId: adaPhoneId,
        userId: adaId,
        apnsToken: first,
        environment: 'sandbox',
      });

      await apnsRegistrations.save({
        deviceTokenId: gracePhoneId,
        userId: graceId,
        apnsToken: first,
        environment: 'sandbox',
      });

      await expect(
        apnsRegistrations.listForUser({ userId: adaId }),
      ).resolves.toEqual([]);
      await expect(
        apnsRegistrations.listForUser({ userId: graceId }),
      ).resolves.toHaveLength(1);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleApnsRegistrationRepository saves concurrently',
  () => {
    it('leaves one row holding a token two devices register at once', async () => {
      const { apnsRegistrations, database } = PushDatabase.required(store);

      await Promise.all([
        apnsRegistrations.save({
          deviceTokenId: adaPhoneId,
          userId: adaId,
          apnsToken: first,
          environment: 'sandbox',
        }),
        apnsRegistrations.save({
          deviceTokenId: gracePhoneId,
          userId: graceId,
          apnsToken: first,
          environment: 'sandbox',
        }),
      ]);

      await expect(
        database.system
          .select()
          .from(apnsRegistrationTable)
          .where(eq(apnsRegistrationTable.apnsToken, first)),
      ).resolves.toHaveLength(1);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleApnsRegistrationRepository lists',
  () => {
    it('lists a person’s registrations oldest first, and no one else’s', async () => {
      const { apnsRegistrations, database } = PushDatabase.required(store);
      const [secondPhone] = await database.system
        .insert(deviceTokenTable)
        .values({
          userId: adaId,
          tokenHash: 'hash-ada-tablet',
          tokenStart: 'adatab',
          name: 'Ada’s other iPhone',
          platform: 'ios',
        })
        .returning({ id: deviceTokenTable.id });
      await apnsRegistrations.save({
        deviceTokenId: adaPhoneId,
        userId: adaId,
        apnsToken: first,
        environment: 'sandbox',
      });
      await apnsRegistrations.save({
        deviceTokenId: secondPhone?.id ?? '',
        userId: adaId,
        apnsToken: second,
        environment: 'production',
      });
      await apnsRegistrations.save({
        deviceTokenId: gracePhoneId,
        userId: graceId,
        apnsToken: 'c'.repeat(64),
        environment: 'sandbox',
      });

      const listed = await apnsRegistrations.listForUser({ userId: adaId });

      expect(listed.map(({ apnsToken }) => apnsToken)).toEqual([first, second]);
    });

    it('refuses an environment Apple does not have', async () => {
      const { database } = PushDatabase.required(store);

      await expect(
        database.system.insert(apnsRegistrationTable).values({
          deviceTokenId: adaPhoneId,
          userId: adaId,
          apnsToken: first,
          // SAFETY: proves the database check refuses what the type forbids.
          environment: 'staging' as 'sandbox',
        }),
      ).rejects.toThrow();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleApnsRegistrationRepository deletes',
  () => {
    it('deletes only the device’s own registration', async () => {
      const { apnsRegistrations } = PushDatabase.required(store);
      await apnsRegistrations.save({
        deviceTokenId: adaPhoneId,
        userId: adaId,
        apnsToken: first,
        environment: 'sandbox',
      });
      await apnsRegistrations.save({
        deviceTokenId: gracePhoneId,
        userId: graceId,
        apnsToken: second,
        environment: 'sandbox',
      });

      await apnsRegistrations.deleteForDevice({ deviceTokenId: adaPhoneId });
      await apnsRegistrations.deleteForDevice({ deviceTokenId: adaPhoneId });

      await expect(
        apnsRegistrations.listForUser({ userId: adaId }),
      ).resolves.toEqual([]);
      await expect(
        apnsRegistrations.listForUser({ userId: graceId }),
      ).resolves.toHaveLength(1);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleApnsRegistrationRepository deletes a registration that Apple reported gone',
  () => {
    it('keeps the new token of a device that registered again after the old one went gone', async () => {
      const { apnsRegistrations } = PushDatabase.required(store);
      await apnsRegistrations.save({
        deviceTokenId: adaPhoneId,
        userId: adaId,
        apnsToken: first,
        environment: 'sandbox',
      });
      const [recorded] = await apnsRegistrations.listForUser({ userId: adaId });
      await apnsRegistrations.save({
        deviceTokenId: adaPhoneId,
        userId: adaId,
        apnsToken: second,
        environment: 'sandbox',
      });

      await apnsRegistrations.deleteGone({
        id: recorded?.id ?? '',
        apnsToken: first,
      });

      await expect(
        apnsRegistrations.listForUser({ userId: adaId }),
      ).resolves.toMatchObject([{ id: recorded?.id, apnsToken: second }]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleApnsRegistrationRepository deletes what is gone and by cascade',
  () => {
    it('deletes a registration whose token Apple reported gone', async () => {
      const { apnsRegistrations } = PushDatabase.required(store);
      await apnsRegistrations.save({
        deviceTokenId: adaPhoneId,
        userId: adaId,
        apnsToken: first,
        environment: 'sandbox',
      });
      const [gone] = await apnsRegistrations.listForUser({ userId: adaId });

      await apnsRegistrations.deleteGone({
        id: gone?.id ?? '',
        apnsToken: first,
      });

      await expect(
        apnsRegistrations.listForUser({ userId: adaId }),
      ).resolves.toEqual([]);
    });

    it('deletes a device’s registration when the device is revoked', async () => {
      const { apnsRegistrations, database } = PushDatabase.required(store);
      await apnsRegistrations.save({
        deviceTokenId: adaPhoneId,
        userId: adaId,
        apnsToken: first,
        environment: 'sandbox',
      });

      await database.system
        .delete(deviceTokenTable)
        .where(eq(deviceTokenTable.id, adaPhoneId));

      await expect(
        apnsRegistrations.listForUser({ userId: adaId }),
      ).resolves.toEqual([]);
    });

    it('deletes a person’s registrations with the person', async () => {
      const { apnsRegistrations, database } = PushDatabase.required(store);
      await apnsRegistrations.save({
        deviceTokenId: adaPhoneId,
        userId: adaId,
        apnsToken: first,
        environment: 'sandbox',
      });

      await database.system.delete(userTable).where(eq(userTable.id, adaId));

      await expect(
        apnsRegistrations.listForUser({ userId: adaId }),
      ).resolves.toEqual([]);
    });
  },
);
