import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  jiraPeople,
  jiraSites,
  RateLimitPauseDatabase,
} from '#src/connections/__tests__/support/rate-limit-pauses/rate-limit-pause-database.ts';

const databaseUrl = inject('databaseUrl');
let store: RateLimitPauseDatabase | undefined;

const earlier = new Date('2026-11-30T10:00:00.000Z');
const later = new Date('2026-11-30T10:20:00.000Z');

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await RateLimitPauseDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_rate_limit_pause_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await store?.addSite({
    id: jiraSites.adaExample,
    connectedBy: jiraPeople.ada,
  });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleRateLimitPauseRepository', () => {
  it('has no pause for a connection that was never limited', async () => {
    const { pauses } = RateLimitPauseDatabase.required(store);

    expect(
      await pauses.pausedUntil({ connectionId: jiraSites.adaExample }),
    ).toBeNull();
  });

  it('holds the latest pause it is given and never shortens one', async () => {
    const { pauses } = RateLimitPauseDatabase.required(store);

    await pauses.pause({ connectionId: jiraSites.adaExample, until: later });
    await pauses.pause({ connectionId: jiraSites.adaExample, until: earlier });

    expect(
      await pauses.pausedUntil({ connectionId: jiraSites.adaExample }),
    ).toEqual(later);
  });

  it('forgets the pause with the connection', async () => {
    const { pauses, database } = RateLimitPauseDatabase.required(store);
    await pauses.pause({ connectionId: jiraSites.adaExample, until: later });

    await database.system.delete(connectionTable);

    expect(
      await pauses.pausedUntil({ connectionId: jiraSites.adaExample }),
    ).toBeNull();
  });
});
