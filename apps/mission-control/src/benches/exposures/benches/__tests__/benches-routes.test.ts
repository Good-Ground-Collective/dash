import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  BenchFixtures,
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

describe('GET /api/benches', () => {
  it('lists every bench by bench id, with what it last reported, including one that has not reported', async () => {
    await served.authorizationFor({
      kind: 'bench',
      name: 'Quiet Mac',
      benchId: 'quiet-mac',
      description: 'Never reports',
      scopes: ['telemetry:write'],
    });
    await served.report({
      benchId: 'studio-mac',
      report: 'info',
      authorization,
      message: BenchFixtures.info(),
    });

    const response = await served.get({ url: '/api/benches' });

    expect(response.body['benches']).toMatchObject([
      { benchId: 'quiet-mac', info: null, lastReportedAt: null },
      { benchId: 'studio-mac', info: { hostname: 'studio-mac.local' } },
    ]);
  });

  it('asks a caller without a session to sign in', async () => {
    const response = await served.get({ url: '/api/benches', headers: {} });

    expect(response.statusCode).toBe(401);
  });
});

describe('GET /api/benches/:benchId/metrics', () => {
  it('serves the last 48 hours from raw samples and what is older from rollups, without overlap', async () => {
    const rolledUp = BenchFixtures.rollup('2026-11-26T10:00:00.000Z');
    served.records.rollups.push({
      principalId: served.records.principalOf({
        workspaceId: foundingWorkspaceId,
        benchId: 'studio-mac',
      }),
      rollup: rolledUp,
    });
    await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message: BenchFixtures.metrics('2026-11-30T11:00:00.000Z'),
    });

    const response = await served.get({
      url: BenchFixtures.metricsPath(
        '2026-11-25T00:00:00.000Z',
        '2026-11-30T12:00:00.000Z',
      ),
    });

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      benchId: 'studio-mac',
      samples: [{ sampledAt: '2026-11-30T11:00:00.000Z', cpuPercent: 40 }],
      rollups: [rolledUp],
    });
  });

  it('answers a range inside the last 48 hours from raw samples only', async () => {
    await served.report({
      benchId: 'studio-mac',
      report: 'metrics',
      authorization,
      message: BenchFixtures.metrics('2026-11-30T11:00:00.000Z'),
    });

    const response = await served.get({
      url: BenchFixtures.metricsPath(
        '2026-11-30T10:00:00.000Z',
        '2026-11-30T12:00:00.000Z',
      ),
    });

    expect(response.body).toMatchObject({
      samples: [{ sampledAt: '2026-11-30T11:00:00.000Z' }],
      rollups: [],
    });
  });
});

describe('GET /api/benches/:benchId/metrics refusals', () => {
  it('answers 404 for a bench that does not exist', async () => {
    const response = await served.get({
      url: '/api/benches/nowhere/metrics?from=2026-11-30T10:00:00.000Z&to=2026-11-30T12:00:00.000Z',
    });

    expect(response).toMatchObject({
      statusCode: 404,
      body: { code: 'BENCH_NOT_FOUND' },
    });
  });

  it('refuses a range that ends before it starts', async () => {
    const response = await served.get({
      url: BenchFixtures.metricsPath(
        '2026-11-30T12:00:00.000Z',
        '2026-11-30T10:00:00.000Z',
      ),
    });

    expect(response.statusCode).toBe(400);
  });

  it('asks a caller without a session to sign in', async () => {
    const response = await served.get({
      url: BenchFixtures.metricsPath(
        '2026-11-30T10:00:00.000Z',
        '2026-11-30T12:00:00.000Z',
      ),
      headers: {},
    });

    expect(response.statusCode).toBe(401);
  });
});

describe('the bench list and metrics across workspaces', () => {
  const metricsPath = BenchFixtures.metricsPath(
    '2026-11-30T10:00:00.000Z',
    '2026-11-30T12:00:00.000Z',
  );

  it('lists nothing of another workspace and answers 404 for its bench id', async () => {
    const cookie = await served.accounts.memberOfAnotherWorkspace();

    const listed = await served.get({
      url: '/api/benches',
      headers: { cookie },
    });
    const metrics = await served.get({
      url: metricsPath,
      headers: { cookie },
    });

    expect(listed).toMatchObject({ statusCode: 200, body: { benches: [] } });
    expect(metrics).toMatchObject({
      statusCode: 404,
      body: { code: 'BENCH_NOT_FOUND' },
    });
  });

  it('answers 409 to someone who has left their active workspace', async () => {
    served.accounts.tables.workspaceMember.splice(0);

    const listed = await served.get({ url: '/api/benches' });
    const metrics = await served.get({ url: metricsPath });

    expect([listed, metrics]).toMatchObject([
      { statusCode: 409, body: { code: 'NO_ACTIVE_WORKSPACE' } },
      { statusCode: 409, body: { code: 'NO_ACTIVE_WORKSPACE' } },
    ]);
  });
});
