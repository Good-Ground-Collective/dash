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

import { DeviceTokensDatabase } from '#src/auth/__tests__/support/device-tokens-database.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';

const databaseUrl = inject('databaseUrl');
let store: DeviceTokensDatabase | undefined;

const phone = {
  tokenStart: 'dash_device_abcdef',
  name: 'Ada’s phone',
  platform: 'ios',
  activeWorkspaceId: null,
} as const;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await DeviceTokensDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_device_tokens',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleDeviceTokenRepository', () => {
  it('finds a stored row by its hash', async () => {
    const { tokens } = DeviceTokensDatabase.required(store);
    const stored = await tokens.insert({
      userId: adaId,
      tokenHash: 'hash-1',
      ...phone,
    });

    await expect(tokens.findByHash({ tokenHash: 'hash-1' })).resolves.toEqual(
      stored,
    );
    await expect(tokens.findByHash({ tokenHash: 'other' })).resolves.toBeNull();
    expect(stored.lastUsedAt).toBeNull();
  });

  it('finds a row only when its owner is a person', async () => {
    const { tokens, database } = DeviceTokensDatabase.required(store);
    const [service] = await database.system
      .insert(userTable)
      .values({
        name: 'Build bot',
        email: 'bot@service.dash.invalid',
        kind: 'service',
      })
      .returning({ id: userTable.id });
    await tokens.insert({
      userId: service?.id ?? '',
      tokenHash: 'service-hash',
      ...phone,
    });
    const person = await tokens.insert({
      userId: adaId,
      tokenHash: 'person-hash',
      ...phone,
    });

    await expect(
      tokens.findByHash({ tokenHash: 'service-hash' }),
    ).resolves.toBeNull();
    await expect(
      tokens.findByHash({ tokenHash: 'person-hash' }),
    ).resolves.toEqual(person);
  });

  it('refuses a second row with the same hash', async () => {
    const { tokens } = DeviceTokensDatabase.required(store);
    await tokens.insert({ userId: adaId, tokenHash: 'hash-1', ...phone });

    await expect(
      tokens.insert({ userId: graceId, tokenHash: 'hash-1', ...phone }),
    ).rejects.toThrow();
  });

  it('lists a person’s rows oldest first, and no one else’s', async () => {
    const { tokens } = DeviceTokensDatabase.required(store);
    await tokens.insert({ userId: adaId, tokenHash: 'a', ...phone });
    await tokens.insert({ userId: graceId, tokenHash: 'g', ...phone });
    await tokens.insert({ userId: adaId, tokenHash: 'b', ...phone });

    const listed = await tokens.listFor({ userId: adaId });

    expect(listed.map(({ tokenHash }) => tokenHash)).toEqual(['a', 'b']);
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleDeviceTokenRepository touching and deleting',
  () => {
    it('touches only a row never used or last used before the cutoff', async () => {
      const { tokens } = DeviceTokensDatabase.required(store);
      const row = await tokens.insert({
        userId: adaId,
        tokenHash: 'hash-1',
        ...phone,
      });
      const first = new Date('2026-03-01T12:00:00Z');
      const cutoff = new Date('2026-03-01T11:59:00Z');

      await expect(
        tokens.touch({ id: row.id, at: first, olderThan: cutoff }),
      ).resolves.toBe(true);
      await expect(
        tokens.touch({
          id: row.id,
          at: new Date('2026-03-01T12:00:30Z'),
          olderThan: cutoff,
        }),
      ).resolves.toBe(false);
      await expect(
        tokens.findByHash({ tokenHash: 'hash-1' }),
      ).resolves.toMatchObject({ lastUsedAt: first });
      await expect(
        tokens.touch({
          id: row.id,
          at: new Date('2026-03-01T12:02:00Z'),
          olderThan: new Date('2026-03-01T12:01:00Z'),
        }),
      ).resolves.toBe(true);
    });

    it('deletes only the caller’s own row', async () => {
      const { tokens } = DeviceTokensDatabase.required(store);
      const row = await tokens.insert({
        userId: adaId,
        tokenHash: 'hash-1',
        ...phone,
      });

      await expect(
        tokens.deleteOwn({ userId: graceId, id: row.id }),
      ).resolves.toBe(false);
      await expect(tokens.listFor({ userId: adaId })).resolves.toHaveLength(1);
      await expect(
        tokens.deleteOwn({ userId: adaId, id: row.id }),
      ).resolves.toBe(true);
      await expect(tokens.listFor({ userId: adaId })).resolves.toEqual([]);
    });

    it('deletes a person’s rows with the person', async () => {
      const { tokens, database } = DeviceTokensDatabase.required(store);
      await tokens.insert({ userId: adaId, tokenHash: 'hash-1', ...phone });

      await database.system.delete(userTable).where(eq(userTable.id, adaId));

      await expect(
        tokens.findByHash({ tokenHash: 'hash-1' }),
      ).resolves.toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleDeviceTokenRepository deleting by hash',
  () => {
    it('deletes the row with a token hash', async () => {
      const { tokens } = DeviceTokensDatabase.required(store);
      await tokens.insert({ userId: adaId, tokenHash: 'hash-1', ...phone });

      await expect(tokens.deleteByHash({ tokenHash: 'nope' })).resolves.toBe(
        false,
      );
      await expect(tokens.deleteByHash({ tokenHash: 'hash-1' })).resolves.toBe(
        true,
      );
      await expect(
        tokens.findByHash({ tokenHash: 'hash-1' }),
      ).resolves.toBeNull();
    });
  },
);
