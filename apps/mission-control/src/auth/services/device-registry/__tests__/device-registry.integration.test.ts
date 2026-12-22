import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { DeviceTokensDatabase } from '#src/auth/__tests__/support/device-tokens-database.ts';
import { StoredDeviceRegistry } from '#src/auth/services/device-registry/device-registry.ts';
import { adaId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

const databaseUrl = inject('databaseUrl');
let store: DeviceTokensDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await DeviceTokensDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_device_registry',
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
  'StoredDeviceRegistry over Postgres',
  () => {
    it('revokes false for a device id that is not a uuid instead of raising 22P02', async () => {
      const { tokens } = DeviceTokensDatabase.required(store);
      const registry = new StoredDeviceRegistry({ tokens });

      await expect(
        registry.revoke({ personId: adaId, deviceId: 'not-a-uuid' }),
      ).resolves.toBe(false);
    });
  },
);
