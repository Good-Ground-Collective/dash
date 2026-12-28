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
import { SummariesDatabase } from '#src/summaries/__tests__/support/summaries-database.ts';
import { DrizzleUserPresenceRepository } from '#src/presence/repositories/user-presence/user-presence-repository.ts';

const databaseUrl = inject('databaseUrl');
let store: SummariesDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await SummariesDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_user_presence',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleUserPresenceRepository', () => {
  it('has a person who never switched it not away, with no time', async () => {
    const presence = new DrizzleUserPresenceRepository({
      database: SummariesDatabase.required(store).database,
    });

    await expect(presence.read({ userId: adaId })).resolves.toEqual({
      away: false,
      updatedAt: null,
    });
  });

  it('keeps each person’s latest choice apart from the others', async () => {
    const presence = new DrizzleUserPresenceRepository({
      database: SummariesDatabase.required(store).database,
    });

    const first = await presence.setAway({ userId: adaId, away: true });
    await presence.setAway({ userId: graceId, away: true });
    await presence.setAway({ userId: graceId, away: false });

    expect(first.away).toBe(true);
    expect(first.updatedAt).toEqual(expect.any(String));
    await expect(presence.read({ userId: adaId })).resolves.toEqual(first);
    await expect(presence.read({ userId: graceId })).resolves.toMatchObject({
      away: false,
    });
  });

  it('deletes a person’s choice with the person', async () => {
    const { database } = SummariesDatabase.required(store);
    const presence = new DrizzleUserPresenceRepository({ database });
    await presence.setAway({ userId: adaId, away: true });

    await database.system.delete(userTable);

    await expect(presence.read({ userId: adaId })).resolves.toMatchObject({
      away: false,
      updatedAt: null,
    });
  });
});
