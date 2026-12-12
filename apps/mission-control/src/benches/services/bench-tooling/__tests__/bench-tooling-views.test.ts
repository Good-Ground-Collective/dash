import { beforeEach, describe, expect, it } from 'vitest';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import { BenchFixtures } from '#src/benches/__tests__/support/bench-fixtures.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import { OwnedBenchToolingViews } from '#src/benches/services/bench-tooling/bench-tooling-views.ts';

const ownerUserId = '00000000-0000-4000-8000-0000000000a1';
const studioMac: ServicePrincipal = {
  id: '00000000-0000-4000-8000-0000000000b1',
  email: 'svc-00000000-0000-4000-8000-0000000000b1@service.invalid',
  name: 'Studio Mac',
  ownerUserId,
  benchId: 'studio-mac',
  agentName: null,
  description: '',
  hue: 'neutral',
  scopes: [],
  createdAt: '2026-11-01T00:00:00.000Z',
};

let records: InMemoryBenchRecords;

class Reports {
  static async info(props: {
    daemonVersion: string;
    plugins?: { id: string; version: string }[];
    dashHooksVersion?: string;
  }): Promise<void> {
    await records.update({
      principalId: studioMac.id,
      reportedAt: new Date('2026-11-30T12:00:00.000Z'),
      change: { info: { ...BenchFixtures.info().payload, ...props } },
    });
  }

  static view(latest: Record<string, string> = {}) {
    return new OwnedBenchToolingViews({
      principals: { listOwnedBy: async () => [studioMac] },
      states: records,
      versions: { latest: async () => latest },
    }).view({ ownerUserId, benchId: 'studio-mac' });
  }
}

beforeEach(() => {
  records = new InMemoryBenchRecords();
  records.addBench({
    principalId: studioMac.id,
    benchId: 'studio-mac',
    name: studioMac.name,
  });
});

describe('OwnedBenchToolingViews', () => {
  it('compares the daemon and each plugin with its latest version', async () => {
    const latest = {
      'bench-daemon': '0.4.0',
      'flight-rules@flight-rules': '3.40.0',
      'dash-heartbeats@dash': '1.21.0',
    };
    await Reports.info({
      daemonVersion: '0.3.0',
      plugins: [
        { id: 'flight-rules@flight-rules', version: '3.39.0' },
        { id: 'dash-heartbeats@dash', version: '1.21.0' },
      ],
      dashHooksVersion: '1.4.2',
    });

    const view = await Reports.view(latest);

    expect(view).toEqual({
      benchId: 'studio-mac',
      behind: true,
      daemon: {
        id: 'bench-daemon',
        installedVersion: '0.3.0',
        latestVersion: '0.4.0',
        behind: true,
      },
      plugins: [
        {
          id: 'flight-rules@flight-rules',
          installedVersion: '3.39.0',
          latestVersion: '3.40.0',
          behind: true,
        },
        {
          id: 'dash-heartbeats@dash',
          installedVersion: '1.21.0',
          latestVersion: '1.21.0',
          behind: false,
        },
      ],
      dashHooksVersion: '1.4.2',
    });
  });

  it('is not behind when everything is current', async () => {
    const latest = { 'bench-daemon': '0.3.0', 'dash-heartbeats@dash': '1.0.0' };
    await Reports.info({
      daemonVersion: '0.3.0',
      plugins: [{ id: 'dash-heartbeats@dash', version: '1.0.0' }],
    });

    expect(await Reports.view(latest)).toMatchObject({
      behind: false,
      dashHooksVersion: null,
    });
  });
});

describe('OwnedBenchToolingViews of what is unknown', () => {
  it('shows a plugin the bench did not report as unknown, never behind', async () => {
    const latest = {
      'bench-daemon': '0.3.0',
      'flight-rules@flight-rules': '3.40.0',
    };
    await Reports.info({ daemonVersion: '0.3.0' });

    const view = await Reports.view(latest);

    expect(view.behind).toBe(false);
    expect(view.plugins[0]).toEqual({
      id: 'flight-rules@flight-rules',
      installedVersion: null,
      latestVersion: '3.40.0',
      behind: null,
    });
  });

  it('shows a version that is not a number as unknown, never behind', async () => {
    const latest = {
      'bench-daemon': '0.4.0',
      'dash-heartbeats@dash': '1.21.0',
    };
    await Reports.info({
      daemonVersion: 'dev',
      plugins: [{ id: 'dash-heartbeats@dash', version: 'unknown' }],
    });

    const view = await Reports.view(latest);

    expect(view.daemon.behind).toBeNull();
    expect(view.plugins[1]?.behind).toBeNull();
    expect(view.behind).toBeNull();
  });

  it('shows no latest version as unknown, never behind', async () => {
    await Reports.info({ daemonVersion: '0.3.0' });

    const view = await Reports.view();

    expect(view.daemon).toMatchObject({ latestVersion: null, behind: null });
    expect(view.behind).toBeNull();
  });

  it('shows a bench that has not reported with everything unknown', async () => {
    const latest = { 'bench-daemon': '0.4.0' };

    expect(await Reports.view(latest)).toMatchObject({
      behind: null,
      daemon: { installedVersion: null, latestVersion: '0.4.0', behind: null },
      dashHooksVersion: null,
    });
  });

  it('refuses a bench the person does not own', async () => {
    await expect(
      new OwnedBenchToolingViews({
        principals: { listOwnedBy: async () => [studioMac] },
        states: records,
        versions: { latest: async () => ({}) },
      }).view({ ownerUserId, benchId: 'someone-elses' }),
    ).rejects.toBeInstanceOf(BenchNotFoundError);
  });
});
