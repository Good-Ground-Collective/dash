import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { HarnessUpdatesHarness } from '#src/benches/__tests__/support/harness-updates-harness.ts';
import { PairedTwins } from '#src/benches/__tests__/support/paired-twins.ts';
import {
  benchIds,
  BenchRecordsDatabase,
} from '#src/benches/__tests__/support/bench-records-database.ts';
import { BenchReportRetentionWorkflows } from '#src/benches/services/bench-report-retention-workflows/bench-report-retention-workflows.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: BenchRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await BenchRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_bench_report_retention',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

const wholeYear = {
  from: new Date('2026-01-01T00:00:00.000Z'),
  until: new Date('2027-01-01T00:00:00.000Z'),
};

const withDatabase = describe.skipIf(databaseUrl === null);

withDatabase('bench report retention on Postgres', () => {
  it('keeps samples at full detail for 48 hours and rollups for 90 days, and nothing older', async () => {
    const { samples, rollups } = BenchRecordsDatabase.required(store);
    const workflows = new BenchReportRetentionWorkflows({ samples, rollups });
    for (const sampledAt of [
      '2026-08-30T12:01:00.000Z',
      '2026-09-01T12:01:00.000Z',
      '2026-11-28T11:59:00.000Z',
      '2026-11-28T12:01:00.000Z',
    ]) {
      await samples.record({
        principalId: benchIds.studioMac,
        sample: BenchFixtures.sample(sampledAt),
      });
    }

    await workflows.run({ now: new Date('2026-11-30T12:00:00.000Z') });

    expect(
      (
        await samples.listBetween({
          workspaceId: foundingWorkspaceId,
          benchId: 'studio-mac',
          ...wholeYear,
        })
      ).map((sample) => sample.sampledAt),
    ).toEqual(['2026-11-28T12:01:00.000Z']);
    expect(
      (
        await rollups.listStartingBetween({
          workspaceId: foundingWorkspaceId,
          benchId: 'studio-mac',
          from: wholeYear.from,
          before: wholeYear.until,
        })
      ).map((rollup) => rollup.bucketStart),
    ).toEqual([
      '2026-09-01T12:00:00.000Z',
      '2026-11-28T11:55:00.000Z',
      '2026-11-28T12:00:00.000Z',
    ]);
  });
});

withDatabase('bench report retention on Postgres between windows', () => {
  it('prunes on a window boundary when a run lands between boundaries, rolling the pruned window up first', async () => {
    const { samples, rollups } = BenchRecordsDatabase.required(store);
    const workflows = new BenchReportRetentionWorkflows({ samples, rollups });
    for (const sampledAt of [
      '2026-11-28T12:03:00.000Z',
      '2026-11-28T12:05:00.000Z',
    ]) {
      await samples.record({
        principalId: benchIds.studioMac,
        sample: BenchFixtures.sample(sampledAt),
      });
    }

    const outcome = await workflows.run({
      now: new Date('2026-11-30T12:02:00.000Z'),
    });

    expect(outcome).toEqual({
      windowsRolledUp: 2,
      samplesDeleted: 1,
      rollupsDeleted: 0,
    });
    expect(
      (
        await samples.listBetween({
          workspaceId: foundingWorkspaceId,
          benchId: 'studio-mac',
          ...wholeYear,
        })
      ).map((sample) => sample.sampledAt),
    ).toEqual(['2026-11-28T12:05:00.000Z']);
    expect(
      (
        await rollups.listStartingBetween({
          workspaceId: foundingWorkspaceId,
          benchId: 'studio-mac',
          from: wholeYear.from,
          before: wholeYear.until,
        })
      ).map((rollup) => [rollup.bucketStart, rollup.sampleCount]),
    ).toEqual([
      ['2026-11-28T12:00:00.000Z', 1],
      ['2026-11-28T12:05:00.000Z', 1],
    ]);
  });
});

describe('BenchesModule with one bench id in two workspaces', () => {
  let twins: Awaited<ReturnType<typeof PairedTwins.start>>;

  beforeEach(async () => {
    twins = await PairedTwins.start();
  });

  afterEach(async () => {
    await twins.served.stop();
    vi.useRealTimers();
  });

  it('keeps their state apart and announces each report to its own workspace', async () => {
    const { served, ada, grace } = twins;
    await served.report({
      benchId: 'studio-mac',
      report: 'info',
      authorization: ada.authorization,
      message: BenchFixtures.info(),
    });
    await served.report({
      benchId: 'studio-mac',
      report: 'processes',
      authorization: grace.authorization,
      message: BenchFixtures.processes(),
    });

    const listed = await Promise.all(
      [ada, grace].map(({ cookie }) =>
        served.get({ url: '/api/benches', headers: { cookie } }),
      ),
    );

    expect(listed.map(({ body }) => body['benches'])).toMatchObject([
      [{ info: { hostname: 'studio-mac.local' }, processes: null }],
      [{ info: null, processes: { processes: [{ name: 'claude' }] } }],
    ]);
    expect(served.published.map(({ audience }) => audience)).toEqual([
      { kind: 'workspace', workspaceId: ada.workspaceId },
      { kind: 'workspace', workspaceId: grace.workspaceId },
    ]);
  });
});

describe('BenchesModule metrics under one bench id', () => {
  let twins: Awaited<ReturnType<typeof PairedTwins.start>>;

  beforeEach(async () => {
    twins = await PairedTwins.start();
  });

  afterEach(async () => {
    await twins.served.stop();
    vi.useRealTimers();
  });

  it('serves each workspace only its own bench’s samples and rollups', async () => {
    const { served, ada, grace } = twins;
    for (const [twin, cpuPercent] of [
      [ada, 10],
      [grace, 90],
    ] as const) {
      await served.report({
        benchId: 'studio-mac',
        report: 'metrics',
        authorization: twin.authorization,
        message: BenchFixtures.metrics('2026-11-30T11:00:00.000Z', {
          cpuPercent,
        }),
      });
      served.records.rollups.push({
        principalId: served.records.principalOf({
          workspaceId: twin.workspaceId,
          benchId: 'studio-mac',
        }),
        rollup: {
          ...BenchFixtures.rollup('2026-11-26T10:00:00.000Z'),
          sampleCount: cpuPercent,
        },
      });
    }

    const measured = await Promise.all(
      [ada, grace].map(({ cookie }) =>
        served.get({
          url: BenchFixtures.metricsPath(
            '2026-11-25T00:00:00.000Z',
            '2026-11-30T12:00:00.000Z',
          ),
          headers: { cookie },
        }),
      ),
    );

    expect(measured.map(({ body }) => body)).toMatchObject([
      { samples: [{ cpuPercent: 10 }], rollups: [{ sampleCount: 10 }] },
      { samples: [{ cpuPercent: 90 }], rollups: [{ sampleCount: 90 }] },
    ]);
  });
});

describe('BenchesModule harness lists under one bench id', () => {
  let twins: Awaited<ReturnType<typeof PairedTwins.start>>;

  beforeEach(async () => {
    twins = await PairedTwins.start();
  });

  afterEach(async () => {
    await twins.served.stop();
    vi.useRealTimers();
  });

  it('keeps their harness lists apart when an update reports the version it left', async () => {
    const { served, ada, grace } = twins;
    for (const [twin, harness] of [
      [ada, { id: 'claude-code', version: '2.1.0' }],
      [grace, { id: 'codex', version: '0.40.0' }],
    ] as const) {
      await served.report({
        benchId: 'studio-mac',
        report: 'harnesses',
        authorization: twin.authorization,
        message: {
          ...BenchFixtures.harnesses(),
          payload: { harnesses: [harness] },
        },
      });
    }

    const requested = await served.post({
      url: '/api/benches/studio-mac/harness-updates',
      headers: { cookie: grace.cookie },
      body: { harnessId: 'codex' },
    });
    await served.post({
      url: '/api/benches/studio-mac/commands/results',
      headers: { authorization: grace.authorization },
      body: HarnessUpdatesHarness.result({
        commandId: String(requested.body['commandId']),
        harnessId: 'codex',
        payload: { versionAfter: '0.41.0' },
      }),
    });
    const listed = await Promise.all(
      [ada, grace].map(({ cookie }) =>
        served.get({ url: '/api/benches', headers: { cookie } }),
      ),
    );

    expect(listed.map(({ body }) => body['benches'])).toMatchObject([
      [{ harnesses: { harnesses: [{ id: 'claude-code', version: '2.1.0' }] } }],
      [{ harnesses: { harnesses: [{ id: 'codex', version: '0.41.0' }] } }],
    ]);
    expect(served.published.at(-1)?.audience).toEqual({
      kind: 'workspace',
      workspaceId: grace.workspaceId,
    });
  });
});
