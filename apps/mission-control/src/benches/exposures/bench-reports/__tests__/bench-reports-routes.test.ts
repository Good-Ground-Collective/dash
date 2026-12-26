import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BenchFixtures,
  ciReviewer,
  otherMac,
  studioMac,
} from '#src/benches/__tests__/support/bench-fixtures.ts';
import { BenchesHarness } from '#src/benches/__tests__/support/benches-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let served: BenchesHarness;
let authorization: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-30T12:00:00.000Z'));
  served = await BenchesHarness.start();
  authorization = await served.authorizationFor(studioMac);
});

afterEach(async () => {
  await served.stop();
  vi.useRealTimers();
});

describe('POST /api/benches/:benchId/info, processes and harnesses', () => {
  it('keeps the latest of each report and when the bench last reported', async () => {
    await served.report({
      benchId: 'studio-mac',
      report: 'info',
      authorization,
      message: BenchFixtures.info(),
    });
    await served.report({
      benchId: 'studio-mac',
      report: 'processes',
      authorization,
      message: BenchFixtures.processes(),
    });
    vi.setSystemTime(new Date('2026-11-30T12:00:30.000Z'));
    const response = await served.report({
      benchId: 'studio-mac',
      report: 'harnesses',
      authorization,
      message: BenchFixtures.harnesses(),
    });

    expect(response).toMatchObject({
      statusCode: 200,
      body: {
        benchId: 'studio-mac',
        info: { hostname: 'studio-mac.local' },
        processes: { processes: [{ name: 'claude', instances: 2 }] },
        harnesses: { harnesses: [{ id: 'claude-code', version: '2.1.332' }] },
        lastReportedAt: '2026-11-30T12:00:30.000Z',
      },
    });
  });

  it('publishes bench.updated to the workspace for each report', async () => {
    await served.report({
      benchId: 'studio-mac',
      report: 'info',
      authorization,
      message: BenchFixtures.info(),
    });

    expect(served.published).toMatchObject([
      {
        type: 'bench.updated',
        audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
        data: { benchId: 'studio-mac', info: { hostname: 'studio-mac.local' } },
      },
    ]);
  });

  it('refuses a message of another major version', async () => {
    const response = await served.report({
      benchId: 'studio-mac',
      report: 'info',
      authorization,
      message: { ...BenchFixtures.info(), schemaVersion: '2.0' },
    });

    expect(response.statusCode).toBe(400);
    expect(served.published).toEqual([]);
  });
});

describe('POST /api/benches/:benchId/metrics', () => {
  it('stores a sample once however many times it is sent', async () => {
    const message = BenchFixtures.metrics('2026-11-30T11:59:30.000Z');

    const first = await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message,
    });
    const repeat = await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message: { ...message, id: crypto.randomUUID() },
    });

    expect(first).toEqual({ statusCode: 201, body: { outcome: 'created' } });
    expect(repeat).toEqual({ statusCode: 200, body: { outcome: 'duplicate' } });
    expect(served.records.samples).toHaveLength(1);
  });

  it('keeps a backfilled sample at the time it was taken', async () => {
    await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message: BenchFixtures.metrics('2026-11-30T11:10:00.000Z'),
    });

    expect(served.records.samples).toMatchObject([
      { sample: { sampledAt: '2026-11-30T11:10:00.000Z' } },
    ]);
  });

  it('drops a sample older than raw samples are kept, without counting as the bench being heard from', async () => {
    const response = await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message: BenchFixtures.metrics('2026-11-28T11:59:00.000Z'),
    });

    expect(response).toEqual({ statusCode: 200, body: { outcome: 'expired' } });
    expect(served.records.samples).toEqual([]);
    expect(served.published).toEqual([]);
    expect(
      (
        await served.records.find({
          workspaceId: foundingWorkspaceId,
          benchId: 'studio-mac',
        })
      )?.lastReportedAt,
    ).toBeNull();
  });
});

describe('POST /api/benches/:benchId/metrics expiry', () => {
  it('accepts a sample in the first window kept and drops one in the window before it, when the clock is not on a window boundary', async () => {
    vi.setSystemTime(new Date('2026-11-30T12:02:00.000Z'));

    const boundaryWindow = await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message: BenchFixtures.metrics('2026-11-28T12:03:00.000Z'),
    });
    const keptWindow = await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message: BenchFixtures.metrics('2026-11-28T12:05:00.000Z'),
    });

    expect(boundaryWindow.body).toEqual({ outcome: 'expired' });
    expect(keptWindow.body).toEqual({ outcome: 'created' });
    expect(served.records.samples).toMatchObject([
      { sample: { sampledAt: '2026-11-28T12:05:00.000Z' } },
    ]);
  });
});

describe('POST /api/benches/:benchId/metrics publishing', () => {
  it('does not publish again for a duplicate sample', async () => {
    const message = BenchFixtures.metrics('2026-11-30T11:59:30.000Z');
    await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message,
    });
    vi.setSystemTime(new Date('2026-11-30T12:00:30.000Z'));

    await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message: { ...message, id: crypto.randomUUID() },
    });

    expect(served.published).toHaveLength(1);
    expect(
      (
        await served.records.find({
          workspaceId: foundingWorkspaceId,
          benchId: 'studio-mac',
        })
      )?.lastReportedAt,
    ).toBe('2026-11-30T12:00:00.000Z');
  });

  it('stores a backlog flush without publishing for samples older than the newest, and still publishes a fresh sample', async () => {
    for (const sampledAt of [
      '2026-11-30T11:59:00.000Z',
      '2026-11-30T11:30:00.000Z',
      '2026-11-30T11:40:00.000Z',
    ]) {
      await served.report({
        benchId: 'studio-mac',
        report: 'metrics',
        authorization,
        message: BenchFixtures.metrics(sampledAt),
      });
    }

    expect(served.records.samples).toHaveLength(3);
    expect(served.published).toHaveLength(1);

    vi.setSystemTime(new Date('2026-11-30T12:01:00.000Z'));
    await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message: BenchFixtures.metrics('2026-11-30T12:00:30.000Z'),
    });

    expect(served.published).toHaveLength(2);
    expect(served.published[1]).toMatchObject({
      data: { lastReportedAt: '2026-11-30T12:01:00.000Z' },
    });
  });
});

describe('POST /api/benches/:benchId/metrics fresh samples', () => {
  it('counts a fresh sample as the bench being heard from, and publishes it', async () => {
    await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message: BenchFixtures.metrics('2026-11-30T11:59:30.000Z'),
    });

    expect(served.published).toMatchObject([
      {
        type: 'bench.updated',
        data: {
          benchId: 'studio-mac',
          lastReportedAt: '2026-11-30T12:00:00.000Z',
        },
      },
    ]);
  });
});

describe('POST /api/benches/:benchId reporting for another bench', () => {
  it.each(['info', 'metrics', 'processes', 'harnesses'] as const)(
    'answers 403 to another bench’s key for %s and stores nothing',
    async (report) => {
      const otherAuthorization = await served.authorizationFor(otherMac);
      const messages = {
        info: BenchFixtures.info(),
        metrics: BenchFixtures.metrics('2026-11-30T11:59:30.000Z'),
        processes: BenchFixtures.processes(),
        harnesses: BenchFixtures.harnesses(),
      };

      const response = await served.report({
        benchId: 'studio-mac',
        report,
        authorization: otherAuthorization,
        message: messages[report],
      });

      expect(response).toMatchObject({
        statusCode: 403,
        body: { code: 'BENCH_MISMATCH' },
      });
      expect(served.records.samples).toEqual([]);
      expect(served.published).toEqual([]);
    },
  );

  it('answers 403 to an agent key', async () => {
    const agentAuthorization = await served.authorizationFor(ciReviewer);

    const response = await served.report({
      benchId: 'studio-mac',
      report: 'info',
      authorization: agentAuthorization,
      message: BenchFixtures.info(),
    });

    expect(response).toMatchObject({
      statusCode: 403,
      body: { code: 'BENCH_MISMATCH' },
    });
  });
});
