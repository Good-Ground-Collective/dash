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
import { otherWorkspaceId } from '#src/agents/__tests__/support/agent-records-database.ts';
import {
  benchIds,
  BenchKeys,
  BenchRecordsDatabase,
} from '#src/benches/__tests__/support/bench-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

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
      ...BenchKeys.of(benchIds.studioMac),
      reportedAt: new Date('2026-11-30T12:00:00.000Z'),
      change: { info: BenchFixtures.info().payload },
    });
    await states.update({
      ...BenchKeys.of(benchIds.studioMac),
      reportedAt: new Date('2026-11-30T12:00:30.000Z'),
      change: { harnesses: BenchFixtures.harnesses().payload },
    });
    const latest = await states.update({
      ...BenchKeys.of(benchIds.studioMac),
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
      ...BenchKeys.of(benchIds.studioMac),
      reportedAt: new Date('2026-11-30T12:00:00.000Z'),
      change: {},
    });

    const listed = await states.list({ workspaceId: foundingWorkspaceId });

    expect(listed).toMatchObject([
      { benchId: 'other-mac', info: null, lastReportedAt: null },
      { benchId: 'studio-mac', lastReportedAt: '2026-11-30T12:00:00.000Z' },
    ]);
    expect(
      await states.find({
        workspaceId: foundingWorkspaceId,
        benchId: 'nowhere',
      }),
    ).toBeNull();
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleBenchStateRepository with one bench id in two workspaces',
  () => {
    it('finds and lists each workspace’s own bench, with its own harnesses', async () => {
      const records = BenchRecordsDatabase.required(store);
      await records.pairNeighbourStudioMac();
      for (const [principalId, id] of [
        [benchIds.studioMac, 'claude-code'],
        [benchIds.neighbourStudioMac, 'codex'],
      ] as const) {
        await records.states.update({
          ...BenchKeys.of(principalId),
          reportedAt: new Date('2026-11-30T12:00:00.000Z'),
          change: { harnesses: { harnesses: [{ id, version: '1.0.0' }] } },
        });
      }

      const found = await records.states.find({
        workspaceId: otherWorkspaceId,
        benchId: 'studio-mac',
      });
      const listed = await records.states.list({
        workspaceId: otherWorkspaceId,
      });

      expect(found).toMatchObject({
        name: 'Neighbour Studio Mac',
        harnesses: { harnesses: [{ id: 'codex' }] },
      });
      expect(listed).toEqual([found]);
      expect(
        await records.states.find({
          workspaceId: foundingWorkspaceId,
          benchId: 'studio-mac',
        }),
      ).toMatchObject({
        name: 'Studio Mac',
        harnesses: { harnesses: [{ id: 'claude-code' }] },
      });
    });
  },
);
