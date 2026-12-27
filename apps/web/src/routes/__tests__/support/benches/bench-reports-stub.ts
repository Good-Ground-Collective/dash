import { z } from 'zod';
import {
  BenchMeasurements,
  hour,
  minute,
} from '#support/benches/bench-measurements.ts';
import {
  BenchReportingSeed,
  type StubReporting,
} from '#support/benches/bench-reporting-seed.ts';
import type {
  BenchesStubAnswer,
  StubCompletedUpdate,
} from '#support/benches/benches-stub.ts';

interface StubFrame {
  type: string;
  data: object;
}

const reportNames = ['busy', 'harness-upgrade', 'refresh'] as const;
const scenarioNames = [
  'seeded',
  'empty',
  'unreadable',
  'no-active-workspace',
] as const;
const sandboxes = {
  ready: { ready: true, runtime: { name: 'OrbStack', version: '28.5.2' } },
  'ready-unnamed': { ready: true },
  blocked: { ready: false, reason: 'Docker is not running.' },
  'blocked-long': {
    ready: false,
    reason: `Cannot connect to the Docker daemon at unix:///${'very-long-socket-path'.repeat(12)}. ${'Is it running? '.repeat(16)}`,
  },
  unreported: undefined,
} as const;
const sandboxNameSchema = z.enum([
  'ready',
  'ready-unnamed',
  'blocked',
  'blocked-long',
  'unreported',
]);
const benchesPath = /^\/api\/benches(\/|$)/u;

export const benchReportsStubPropsSchema = z.object({
  publish: z.custom<(frame: StubFrame) => void>(
    (value) => value instanceof Function,
  ),
});

/**
 * What benches report, as Mission Control's `GET /api/benches` and `GET /api/benches/:benchId/metrics`
 * answer it, for the benches `BenchReportingSeed` starts with. Measurements are waves worth of
 * five-minute samples for the last 48 hours, and rollups every half hour before that. `POST
 * /api/benches/__stub/report?name=` makes `studio-mac` busy (`busy`), brings `linux-box` back with
 * a newer harness (`harness-upgrade`) or sends `studio-mac` again as it was (`refresh`), each as a
 * `bench.updated` event. `POST /api/benches/__stub/scenario?name=` sets the benches to `seeded`, `empty`
 * (none paired), `unreadable` (listing them fails) or `no-active-workspace` (every `/api/benches` read
 * answers 409 `NO_ACTIVE_WORKSPACE`, those `BenchesStub` answers included) without any event.
 * `POST /api/benches/__stub/containers?benchId=&name=` has a bench report what it can run containers
 * with (`ready`, `ready-unnamed`, `blocked`, `blocked-long` or `unreported`), adding a bench not held yet, as a
 * `bench.updated` event.
 */
export class BenchReportsStub {
  private benches = BenchReportingSeed.benches();
  private unreadable = false;
  private withoutWorkspace = false;
  private readonly publish: (frame: StubFrame) => void;

  constructor(props: z.input<typeof benchReportsStubPropsSchema>) {
    this.publish = benchReportsStubPropsSchema.parse(props).publish;
  }

  reset(): void {
    this.benches = BenchReportingSeed.benches();
    this.unreadable = false;
    this.withoutWorkspace = false;
  }

  /** `null` when the request is none of this stub's routes. */
  serve(props: {
    method: string;
    pathname: string;
    query: URLSearchParams;
    signedIn: boolean;
  }): BenchesStubAnswer | null {
    if (
      props.method === 'POST' &&
      props.pathname === '/api/benches/__stub/report'
    ) {
      return this.report(props.query.get('name'));
    }

    if (
      props.method === 'POST' &&
      props.pathname === '/api/benches/__stub/scenario'
    ) {
      return this.setScenario(props.query.get('name'));
    }

    if (
      props.method === 'POST' &&
      props.pathname === '/api/benches/__stub/containers'
    ) {
      return this.reportContainers(props.query);
    }

    if (
      this.withoutWorkspace &&
      props.signedIn &&
      props.method === 'GET' &&
      benchesPath.test(props.pathname)
    ) {
      return { status: 409, body: { code: 'NO_ACTIVE_WORKSPACE' } };
    }

    const metricsOf = /^\/api\/benches\/([^/]+)\/metrics$/u.exec(
      props.pathname,
    )?.[1];
    const isList = props.pathname === '/api/benches';
    if (props.method !== 'GET' || (!isList && metricsOf === undefined)) {
      return null;
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (isList && this.unreadable) {
      return { status: 500, body: { code: 'BENCHES_UNAVAILABLE' } };
    }
    if (isList) {
      return {
        status: 200,
        body: { benches: this.benches.map((bench) => this.state(bench)) },
      };
    }
    return this.metrics({
      benchId: decodeURIComponent(metricsOf ?? ''),
      query: props.query,
    });
  }

  /** Has each harness installed at the version it was updated to, as a `bench.updated` event for each bench. */
  applyHarnessVersions(updates: readonly StubCompletedUpdate[]): void {
    for (const update of updates) {
      const bench = this.benches.find(
        ({ benchId }) => benchId === update.benchId,
      );
      if (bench === undefined) continue;

      bench.harnesses = {
        harnesses: (bench.harnesses?.harnesses ?? []).map((harness) =>
          harness.id === update.harnessId
            ? { ...harness, version: update.version }
            : harness,
        ),
      };
      bench.reportedAgoMs = 1000;
      this.publish({ type: 'bench.updated', data: this.state(bench) });
    }
  }

  private reportContainers(query: URLSearchParams): BenchesStubAnswer {
    const benchId = query.get('benchId');
    const name = sandboxNameSchema.safeParse(query.get('name')).data;
    if (benchId === null || name === undefined) {
      return { status: 400, body: { code: 'UNKNOWN_REPORT' } };
    }

    let bench = this.benches.find((held) => held.benchId === benchId);
    if (bench === undefined) {
      bench = BenchReportingSeed.paired(benchId);
      this.benches.push(bench);
    }
    const sandbox = sandboxes[name];
    bench.info = {
      ...(bench.info ?? BenchReportingSeed.pairedInfo(benchId)),
      tasks: sandbox === undefined ? undefined : { sandbox },
    };
    bench.reportedAgoMs = 1000;
    this.publish({ type: 'bench.updated', data: this.state(bench) });
    return { status: 200, body: { reported: name } };
  }

  private setScenario(name: string | null): BenchesStubAnswer {
    const scenario = scenarioNames.find((candidate) => candidate === name);
    if (scenario === undefined) {
      return { status: 400, body: { code: 'UNKNOWN_SCENARIO' } };
    }

    this.benches = scenario === 'empty' ? [] : BenchReportingSeed.benches();
    this.unreadable = scenario === 'unreadable';
    this.withoutWorkspace = scenario === 'no-active-workspace';
    return { status: 200, body: { scenario } };
  }

  private report(name: string | null): BenchesStubAnswer {
    const kind = reportNames.find((candidate) => candidate === name);
    const studio = this.benches.find(({ benchId }) => benchId === 'studio-mac');
    const linux = this.benches.find(({ benchId }) => benchId === 'linux-box');
    if (kind === undefined || studio === undefined || linux === undefined) {
      return { status: 400, body: { code: 'UNKNOWN_REPORT' } };
    }

    if (kind === 'busy') {
      studio.cpuOverride = 91;
      studio.reportedAgoMs = 1000;
    } else if (kind === 'harness-upgrade') {
      linux.harnesses = {
        harnesses: [{ id: 'claude-code', version: '2.1.0' }],
      };
      linux.reportedAgoMs = 1000;
    } else {
      studio.reportedAgoMs = 1000;
    }

    const changed = kind === 'harness-upgrade' ? linux : studio;
    this.publish({ type: 'bench.updated', data: this.state(changed) });
    return { status: 200, body: { reported: kind } };
  }

  private state(bench: StubReporting) {
    return {
      benchId: bench.benchId,
      name: bench.name,
      hue: bench.hue,
      info: bench.info,
      processes: bench.processes,
      harnesses: bench.harnesses,
      lastReportedAt:
        bench.reportedAgoMs === null
          ? null
          : new Date(Date.now() - bench.reportedAgoMs).toISOString(),
    };
  }

  private metrics(props: {
    benchId: string;
    query: URLSearchParams;
  }): BenchesStubAnswer {
    const bench = this.benches.find(({ benchId }) => benchId === props.benchId);
    const from = Date.parse(props.query.get('from') ?? '');
    const to = Date.parse(props.query.get('to') ?? '');
    if (bench === undefined) {
      return { status: 404, body: { code: 'BENCH_NOT_FOUND' } };
    }
    if (Number.isNaN(from) || Number.isNaN(to) || from >= to) {
      return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
    }

    const reportedAt =
      bench.reportedAgoMs === null ? null : Date.now() - bench.reportedAgoMs;
    const rawFrom = Math.max(from, Date.now() - 48 * hour);
    const samples =
      reportedAt === null
        ? []
        : BenchMeasurements.grid({
            from: rawFrom,
            to: Math.min(to, reportedAt),
            step: 5 * minute,
          }).map((at) =>
            BenchMeasurements.sample({
              at,
              cpuPercent:
                at >= reportedAt - 5 * minute ? bench.cpuOverride : null,
            }),
          );
    const rollups =
      reportedAt === null
        ? []
        : BenchMeasurements.grid({
            from,
            to: Math.min(rawFrom, reportedAt),
            step: 30 * minute,
          }).map((at) => BenchMeasurements.rollup(at));

    return {
      status: 200,
      body: {
        benchId: bench.benchId,
        from: new Date(from).toISOString(),
        to: new Date(to).toISOString(),
        samples,
        rollups,
      },
    };
  }
}
