import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import {
  benchIds,
  BenchRecordsDatabase,
} from '#src/benches/__tests__/support/bench-records-database.ts';

const databaseUrl = inject('databaseUrl');
let store: BenchRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await BenchRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_bench_state_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleBenchStateRepository', () => {
  it('keeps each kind of report when another arrives, and the latest of each kind', async () => {
    const { states } = BenchRecordsDatabase.required(store);

    await states.update({
      principalId: benchIds.studioMac,
      reportedAt: new Date('2026-11-30T12:00:00.000Z'),
      change: { info: BenchFixtures.info().payload },
    });
    await states.update({
      principalId: benchIds.studioMac,
      reportedAt: new Date('2026-11-30T12:00:30.000Z'),
      change: { harnesses: BenchFixtures.harnesses().payload },
    });
    const latest = await states.update({
      principalId: benchIds.studioMac,
      reportedAt: new Date('2026-11-30T12:01:00.000Z'),
      change: {
        harnesses: { harnesses: [{ id: 'claude-code', version: '2.2.0' }] },
      },
    });

    expect(latest).toMatchObject({
      benchId: 'studio-mac',
      name: 'Studio Mac',
      info: { hostname: 'studio-mac.local' },
      processes: null,
      harnesses: { harnesses: [{ version: '2.2.0' }] },
      lastReportedAt: '2026-11-30T12:01:00.000Z',
    });
  });

  it('lists a bench that has not reported with empty state', async () => {
    const { states } = BenchRecordsDatabase.required(store);
    await states.update({
      principalId: benchIds.studioMac,
      reportedAt: new Date('2026-11-30T12:00:00.000Z'),
      change: {},
    });

    const listed = await states.list();

    expect(listed).toMatchObject([
      { benchId: 'other-mac', info: null, lastReportedAt: null },
      { benchId: 'studio-mac', lastReportedAt: '2026-11-30T12:00:00.000Z' },
    ]);
    expect(await states.find({ benchId: 'nowhere' })).toBeNull();
  });
});
