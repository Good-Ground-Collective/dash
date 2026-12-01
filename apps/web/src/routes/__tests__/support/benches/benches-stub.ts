import { z } from 'zod';

export interface BenchesStubAnswer {
  status: number;
  body: object | null;
}

interface StubBench {
  benchId: string;
  name: string;
  os: 'darwin' | 'linux' | null;
  added: string[];
  removed: string[];
  samplingIntervalSeconds: number | null;
}

const defaultWatchLists = {
  darwin: ['herdr', 'claude', 'codex', 'docker'],
  linux: ['claude', 'codex'],
};

const overridesSchema = z.object({
  added: z.array(z.string().min(1).max(256)),
  removed: z.array(z.string().min(1).max(256)),
  samplingIntervalSeconds: z.int().min(1).max(3600).nullable(),
});

/**
 * Mission Control's `/api/benches` settings routes for the e2e tests' one person, in memory. It
 * starts with `studio-mac`, which has reported macOS, `linux-box`, which has reported Linux, and
 * `new-bench`, which has not.
 * `POST /api/benches/__stub/refuse` makes changes answer 503 until the next reset.
 */
export class BenchesStub {
  private benches = BenchesStub.seed();
  private refusing = false;

  reset(): void {
    this.benches = BenchesStub.seed();
    this.refusing = false;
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
        os: 'darwin',
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
      {
        benchId: 'linux-box',
        name: 'Linux box',
        os: 'linux',
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
      {
        benchId: 'new-bench',
        name: 'New bench',
        os: null,
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
    ];
  }
}
