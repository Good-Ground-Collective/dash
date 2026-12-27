import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '#lib/api/mission-control.ts';
import { SampleBenches } from '#lib/benches/__tests__/support/sample-benches.ts';
import type { BenchPageEvent } from '#lib/server/benches/benches-loader.ts';
import { MissionControlBenchesLoader } from '#lib/server/benches/benches-loader.ts';

const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

const settings = {
  benchId: 'mac',
  name: 'mac',
  pairerUserId: '10000000-0000-4000-8000-0000000000a0',
  personal: false,
  os: 'darwin',
  defaults: { watchList: ['claude'], samplingIntervalSeconds: 30 },
  overrides: { added: [], removed: [], samplingIntervalSeconds: null },
  effective: { watchList: ['claude'], samplingIntervalSeconds: 30 },
};

const harnessMatrix = {
  benchId: 'mac',
  canUpdate: true,
  harnesses: [
    {
      id: 'claude-code',
      installedVersion: '2.1.0',
      latestVersion: '2.2.0',
      behind: true,
      updatable: true,
      latestCommand: null,
    },
  ],
  actions: [{ id: 'bench-daemon', latestCommand: null }],
};

const tooling = {
  benchId: 'mac',
  behind: true,
  daemon: {
    id: 'bench-daemon',
    installedVersion: '0.3.0',
    latestVersion: '0.4.0',
    behind: true,
  },
  plugins: [],
  dashHooksVersion: '1.2.0',
  outdatedSessions: [],
};

class Visit {
  static of(props: {
    viewer: Viewer | null;
    id?: string;
    down?: boolean;
  }): BenchPageEvent & {
    requested: string[];
  } {
    const requested: string[] = [];
    return {
      requested,
      params: { id: props.id ?? 'mac' },
      parent: async () => ({ viewer: props.viewer, recoveryCodes: null }),
      fetch: async (input) => {
        if (props.down === true) return new Response('nope', { status: 502 });
        const { pathname } = new URL(String(input));
        requested.push(pathname);
        if (pathname === '/api/benches') {
          return Response.json({
            benches: [
              SampleBenches.state('mac'),
              SampleBenches.state('linux'),
              SampleBenches.state('bsd'),
            ],
          });
        }
        if (pathname === '/api/benches/settings') {
          return Response.json({ benches: [settings] });
        }
        if (pathname === '/api/benches/mac/harness-updates') {
          return Response.json(harnessMatrix);
        }
        if (pathname === '/api/benches/mac/tooling') {
          return Response.json(tooling);
        }
        if (pathname.endsWith('/tooling')) {
          return new Response('nope', { status: 500 });
        }
        if (pathname.endsWith('/harness-updates')) {
          return new Response('nope', { status: 500 });
        }
        return Response.json({
          benchId: pathname.split('/')[3],
          from: '2026-11-30T11:50:00.000Z',
          to: '2026-11-30T12:00:00.000Z',
          samples: [SampleBenches.sample()],
          rollups: [],
        });
      },
    };
  }
}

const loader = new MissionControlBenchesLoader({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlBenchesLoader', () => {
  it('reads every bench with its newest sample for a signed-in person', async () => {
    const event = Visit.of({ viewer: ada });

    const { benches } = await loader.page(event);

    expect(benches.status).toBe('loaded');
    expect(benches.status === 'loaded' && benches.benches).toHaveLength(3);
    expect(
      benches.status === 'loaded' && benches.benches[0]?.latest?.cpuPercent,
    ).toBe(40);
    expect(event.requested).toContain('/api/benches/mac/metrics');
  });

  it('reads the same benches for a page that already knows the person is signed in', async () => {
    const event = Visit.of({ viewer: null });

    const benches = await loader.read(event);

    expect(benches.status === 'loaded' && benches.benches).toHaveLength(3);
  });

  it('sends a signed-out visitor to sign in', async () => {
    await expect(loader.page(Visit.of({ viewer: null }))).rejects.toMatchObject(
      { status: 303, location: '/sign-in' },
    );
  });

  it('answers failed, not an error, when Mission Control can not list the benches', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const event = Visit.of({ viewer: ada, down: true });

    await expect(loader.page(event)).resolves.toEqual({
      benches: { status: 'failed' },
      harnessUpdates: {},
      tooling: {},
    });
  });

  it('reads one bench with what it watches', async () => {
    const data = await loader.bench(Visit.of({ viewer: ada, id: 'mac' }));

    expect(data.benchId).toBe('mac');
    expect(data.settings?.benchId).toBe('mac');
    expect(
      data.benches.status === 'loaded' &&
        data.benches.benches.map((bench) => bench.state.benchId),
    ).toEqual(['mac']);
  });

  it('reads the newest sample for only the bench it shows', async () => {
    const event = Visit.of({ viewer: ada, id: 'linux' });

    await loader.bench(event);

    expect(
      event.requested.filter((requested) => requested.endsWith('/metrics')),
    ).toEqual(['/api/benches/linux/metrics']);
  });

  it('answers 404 for a bench the person does not have', async () => {
    await expect(
      loader.bench(Visit.of({ viewer: ada, id: 'not-mine' })),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('reads no sample for a bench the person does not have', async () => {
    const event = Visit.of({ viewer: ada, id: 'not-mine' });

    await expect(loader.bench(event)).rejects.toMatchObject({ status: 404 });

    expect(
      event.requested.filter((requested) => requested.endsWith('/metrics')),
    ).toEqual([]);
  });
});

describe('MissionControlBenchesLoader without a workspace', () => {
  it('says there is no active workspace on every Benches page', async () => {
    const event = {
      ...Visit.of({ viewer: ada }),
      fetch: async () =>
        Response.json({ code: 'NO_ACTIVE_WORKSPACE' }, { status: 409 }),
    };
    const none = { status: 'no-active-workspace' };

    await expect(loader.page(event)).resolves.toMatchObject({
      benches: none,
    });
    await expect(loader.bench(event)).resolves.toMatchObject({
      benches: none,
      settings: null,
    });
    await expect(loader.read(event)).resolves.toEqual(none);
  });
});

describe('MissionControlBenchesLoader sampling intervals', () => {
  it('carries each bench’s sampling interval, and none for a bench without settings', async () => {
    const { benches } = await loader.page(Visit.of({ viewer: ada }));

    expect(
      benches.status === 'loaded' &&
        benches.benches.map((bench) => bench.samplingIntervalSeconds),
    ).toEqual([30, null, null]);
  });

  it('carries the sampling interval on the bench page too', async () => {
    const data = await loader.bench(Visit.of({ viewer: ada, id: 'mac' }));

    expect(
      data.benches.status === 'loaded' &&
        data.benches.benches[0]?.samplingIntervalSeconds,
    ).toBe(30);
  });
});

describe('MissionControlBenchesLoader harnesses', () => {
  it('reads each bench’s harnesses, and leaves out a bench whose harnesses it can not read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const { harnessUpdates } = await loader.page(Visit.of({ viewer: ada }));

    expect(harnessUpdates).toEqual({ mac: harnessMatrix });
  });

  it('reads the harnesses of only the bench it shows, and none for a bench the person does not have', async () => {
    const event = Visit.of({ viewer: ada, id: 'mac' });

    const data = await loader.bench(event);

    expect(data.harnessUpdates).toEqual({ mac: harnessMatrix });
    const missing = Visit.of({ viewer: ada, id: 'not-mine' });
    await expect(loader.bench(missing)).rejects.toMatchObject({ status: 404 });
    expect(
      missing.requested.some((path) => path.endsWith('/harness-updates')),
    ).toBe(false);
  });
});

describe('MissionControlBenchesLoader tooling', () => {
  it('reads each bench’s versions, and leaves out a bench whose versions it can not read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const data = await loader.page(Visit.of({ viewer: ada }));

    expect(data.tooling).toEqual({ mac: tooling });
  });

  it('reads the versions of only the bench it shows, and has none when Mission Control did not send them', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const shown = await loader.bench(Visit.of({ viewer: ada, id: 'mac' }));
    const unread = await loader.bench(Visit.of({ viewer: ada, id: 'linux' }));

    expect(shown.tooling).toEqual(tooling);
    expect(unread.tooling).toBeNull();
  });
});
