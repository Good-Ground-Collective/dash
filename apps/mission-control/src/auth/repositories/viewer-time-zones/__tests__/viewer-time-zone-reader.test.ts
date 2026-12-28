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
import { DrizzleViewerTimeZoneReader } from '#src/auth/repositories/viewer-time-zones/viewer-time-zone-reader.ts';
import {
  adaId,
  graceId,
  linusId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { SpendDatabase } from '#src/spend/__tests__/support/spend-database.ts';

const databaseUrl = inject('databaseUrl');
let store: SpendDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await SpendDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_viewer_time_zone_reader',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleViewerTimeZoneReader', () => {
  it('reads the zone of the person asked about', async () => {
    const { database } = SpendDatabase.required(store);
    await database.system
      .update(userTable)
      .set({ timeZone: 'Asia/Tokyo' })
      .where(eq(userTable.id, graceId));
    const reader = new DrizzleViewerTimeZoneReader({ database });

    await expect(reader.zoneOf({ personId: graceId })).resolves.toBe(
      'Asia/Tokyo',
    );
    await expect(reader.zoneOf({ personId: adaId })).resolves.toBe(
      'America/New_York',
    );
  });

  it('falls back for a zone the runtime doesn’t know, or no such person', async () => {
    const { database } = SpendDatabase.required(store);
    await database.system
      .update(userTable)
      .set({ timeZone: 'Mars/Olympus_Mons' })
      .where(eq(userTable.id, adaId));
    const reader = new DrizzleViewerTimeZoneReader({ database });

    await expect(reader.zoneOf({ personId: adaId })).resolves.toBe(
      'America/New_York',
    );
    await expect(reader.zoneOf({ personId: linusId })).resolves.toBe(
      'America/New_York',
    );
  });
});
