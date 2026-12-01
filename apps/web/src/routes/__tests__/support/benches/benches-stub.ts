import { z } from 'zod';

export interface BenchesStubAnswer {
  status: number;
  body: object | null;
}

interface StubBench {
  benchId: string;
  name: string;
  canUpdate: boolean;
  os: 'darwin' | 'linux' | null;
  added: string[];
  removed: string[];
  samplingIntervalSeconds: number | null;
}

const defaultWatchLists = {
  darwin: ['herdr', 'claude', 'codex', 'docker'],
  linux: ['claude', 'codex'],
};

const updateRequestSchema = z.object({ harnessId: z.string().min(1) });

const stubHarnesses = [
  {
    id: 'claude-code',
    installedVersion: '2.1.0',
    latestVersion: '2.2.0',
    behind: true,
    updatable: true,
  },
  {
    id: 'codex',
    installedVersion: '0.40.0',
    latestVersion: '0.40.0',
    behind: false,
    updatable: true,
  },
];

const overridesSchema = z.object({
  added: z.array(z.string().min(1).max(256)),
  removed: z.array(z.string().min(1).max(256)),
  samplingIntervalSeconds: z.int().min(1).max(3600).nullable(),
});

/**
 * Mission Control's `/api/benches` settings routes for the e2e tests' one person, in memory. It
 * starts with `studio-mac`, which has reported macOS and was paired for harness updates,
 * `linux-box`, which has reported Linux and was not, and `new-bench`, which has not reported and
 * was not. Each reports Claude Code 2.1.0, which is behind, and Codex 0.40.0. Asking for an update
 * records a pending one, which stays pending.
 * `POST /api/benches/__stub/refuse` makes changes answer 503 until the next reset.
 */
export class BenchesStub {
  private benches = BenchesStub.seed();
  private refusing = false;
  private updates = new Map<string, { harnessId: string; commandId: string }>();

  reset(): void {
    this.benches = BenchesStub.seed();
    this.refusing = false;
    this.updates = new Map();
  }

  serve(props: {
    method: string;
    pathname: string;
    body: string;
    signedIn: boolean;
  }): BenchesStubAnswer {
    if (props.pathname === '/api/benches/__stub/refuse') {
      this.refusing = true;
      return { status: 204, body: null };
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (props.method === 'GET' && props.pathname === '/api/benches/settings') {
      return {
        status: 200,
        body: { benches: this.benches.map((bench) => this.settings(bench)) },
      };
    }

    const updatesFor = /^\/api\/benches\/([^/]+)\/harness-updates$/u.exec(
      props.pathname,
    )?.[1];
    if (updatesFor !== undefined) {
      return this.harnessUpdates({
        benchId: decodeURIComponent(updatesFor),
        method: props.method,
        body: props.body,
      });
    }

    const benchId = /^\/api\/benches\/([^/]+)\/settings$/u.exec(
      props.pathname,
    )?.[1];
    if (props.method === 'PUT' && benchId !== undefined) {
      return this.change({
        benchId: decodeURIComponent(benchId),
        body: props.body,
      });
    }
    return { status: 404, body: { code: 'NOT_FOUND' } };
  }

  private harnessUpdates(props: {
    benchId: string;
    method: string;
    body: string;
  }): BenchesStubAnswer {
    const bench = this.benches.find(({ benchId }) => benchId === props.benchId);
    if (bench === undefined) {
      return { status: 404, body: { code: 'BENCH_NOT_FOUND' } };
    }

    const requested = (harnessId: string) => {
      const update = this.updates.get(props.benchId);
      return update?.harnessId === harnessId
        ? {
            commandId: update.commandId,
            harnessId,
            status: 'pending',
            requestedAt: new Date().toISOString(),
            completedAt: null,
            exitStatus: null,
            outputTail: null,
            versionAfter: null,
          }
        : null;
    };

    if (props.method === 'POST') {
      if (!bench.canUpdate) {
        return {
          status: 403,
          body: { code: 'BENCH_HARNESS_UPDATE_NOT_GRANTED' },
        };
      }
      const parsed = updateRequestSchema.safeParse(JSON.parse(props.body));
      if (!parsed.success) {
        return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
      }
      this.updates.set(props.benchId, {
        harnessId: parsed.data.harnessId,
        commandId: '4d2f3f9e-0000-4000-8000-000000000000',
      });
      return { status: 201, body: requested(parsed.data.harnessId) };
    }

    return {
      status: 200,
      body: {
        benchId: bench.benchId,
        canUpdate: bench.canUpdate,
        harnesses: stubHarnesses.map((harness) => ({
          ...harness,
          latestCommand: requested(harness.id),
        })),
      },
    };
  }

  private change(props: { benchId: string; body: string }): BenchesStubAnswer {
    const bench = this.benches.find(({ benchId }) => benchId === props.benchId);
    if (bench === undefined) {
      return { status: 404, body: { code: 'BENCH_NOT_FOUND' } };
    }
    const parsed = overridesSchema.safeParse(JSON.parse(props.body));
    if (!parsed.success) {
      return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
    }
    if (this.refusing) {
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }
    Object.assign(bench, parsed.data);
    return { status: 200, body: this.settings(bench) };
  }

  private settings(bench: StubBench) {
    const defaults = bench.os === null ? null : defaultWatchLists[bench.os];
    return {
      benchId: bench.benchId,
      name: bench.name,
      os: bench.os,
      defaults: { watchList: defaults, samplingIntervalSeconds: 30 },
      overrides: {
        added: bench.added,
        removed: bench.removed,
        samplingIntervalSeconds: bench.samplingIntervalSeconds,
      },
      effective: {
        watchList:
          defaults === null
            ? null
            : [
                ...new Set([
                  ...defaults.filter((name) => !bench.removed.includes(name)),
                  ...bench.added,
                ]),
              ],
        samplingIntervalSeconds: bench.samplingIntervalSeconds ?? 30,
      },
    };
  }

  private static seed(): StubBench[] {
    return [
      {
        benchId: 'studio-mac',
        name: 'Studio Mac',
        canUpdate: true,
        os: 'darwin',
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
      {
        benchId: 'linux-box',
        name: 'Linux box',
        canUpdate: false,
        os: 'linux',
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
      {
        benchId: 'new-bench',
        name: 'New bench',
        canUpdate: false,
        os: null,
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
    ];
  }
}
