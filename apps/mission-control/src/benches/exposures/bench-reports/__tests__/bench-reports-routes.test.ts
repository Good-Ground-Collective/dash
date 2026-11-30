import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BenchFixtures,
  ciReviewer,
  otherMac,
  studioMac,
} from '#src/benches/__tests__/support/bench-fixtures.ts';
import { BenchesHarness } from '#src/benches/__tests__/support/benches-harness.ts';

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
        audience: { kind: 'workspace' },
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

  it('drops a sample older than raw samples are kept', async () => {
    const response = await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message: BenchFixtures.metrics('2026-11-28T11:59:00.000Z'),
    });

    expect(response).toEqual({ statusCode: 200, body: { outcome: 'expired' } });
    expect(served.records.samples).toEqual([]);
  });

  it('counts a sample as the bench being heard from, and publishes it', async () => {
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
