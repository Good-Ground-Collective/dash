import { z } from 'zod';

export interface BenchesStubAnswer {
  status: number;
  body: object | null;
}

interface StubHarness {
  id: string;
  installedVersion: string;
  latestVersion: string;
}

interface StubUpdate {
  harnessId: string;
  commandId: string;
  status: 'pending' | 'succeeded';
  versionAfter: string | null;
}

/** An update the stub finished: the bench's harness now has `version`. */
export interface StubCompletedUpdate {
  benchId: string;
  harnessId: string;
  version: string;
}

interface StubBench {
  benchId: string;
  name: string;
  canUpdate: boolean;
  harnesses: StubHarness[];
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

const overridesSchema = z.object({
  added: z.array(z.string().min(1).max(256)),
  removed: z.array(z.string().min(1).max(256)),
  samplingIntervalSeconds: z.int().min(1).max(3600).nullable(),
});

/**
 * Mission Control's `/api/benches` settings routes for the e2e tests' one person, in memory. It
 * starts with `studio-mac`, which has reported macOS and was paired for harness updates,
 * `linux-box`, which has reported Linux and was not, and `new-bench`, which has not reported and
 * was not. Claude Code is behind on the benches that have it, and Codex is current. Asking for an
 * update records a pending one, which stays pending until `POST /api/benches/__stub/complete-update`
 * finishes every pending update and installs the latest version.
 * `POST /api/benches/__stub/refuse` makes changes, and update requests, answer 503 until the next reset.
 */
export class BenchesStub {
  private benches = BenchesStub.seed();
  private refusing = false;
  private updates = new Map<string, StubUpdate>();

  reset(): void {
    this.benches = BenchesStub.seed();
    this.refusing = false;
    this.updates = new Map();
  }

  /** Finishes each pending update as succeeded with the harness at its latest version, and answers what changed. */
  completeUpdates(): StubCompletedUpdate[] {
    const completed: StubCompletedUpdate[] = [];
    for (const [benchId, update] of this.updates) {
      const harness = this.benches
        .find((bench) => bench.benchId === benchId)
        ?.harnesses.find(({ id }) => id === update.harnessId);
      if (update.status !== 'pending' || harness === undefined) continue;

      harness.installedVersion = harness.latestVersion;
      update.status = 'succeeded';
      update.versionAfter = harness.latestVersion;
      completed.push({
        benchId,
        harnessId: harness.id,
        version: harness.latestVersion,
      });
    }
    return completed;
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

  private requested(benchId: string, harnessId: string) {
    const update = this.updates.get(benchId);
    return update?.harnessId === harnessId
      ? {
          commandId: update.commandId,
          harnessId,
          status: update.status,
          requestedAt: new Date().toISOString(),
          completedAt:
            update.status === 'pending' ? null : new Date().toISOString(),
          exitStatus: update.status === 'pending' ? null : 0,
          outputTail: null,
          versionAfter: update.versionAfter,
        }
      : null;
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
      if (this.refusing) {
        return { status: 503, body: { code: 'UNAVAILABLE' } };
      }
      this.updates.set(props.benchId, {
        harnessId: parsed.data.harnessId,
        commandId: '4d2f3f9e-0000-4000-8000-000000000000',
        status: 'pending',
        versionAfter: null,
      });
      return {
        status: 201,
        body: this.requested(props.benchId, parsed.data.harnessId),
      };
    }

    return {
      status: 200,
      body: {
        benchId: bench.benchId,
        canUpdate: bench.canUpdate,
        harnesses: bench.harnesses.map((harness) => ({
          id: harness.id,
          installedVersion: harness.installedVersion,
          latestVersion: harness.latestVersion,
          behind: harness.installedVersion !== harness.latestVersion,
          updatable: true,
          latestCommand: this.requested(props.benchId, harness.id),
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
        harnesses: [
          {
            id: 'claude-code',
            installedVersion: '2.1.0',
            latestVersion: '2.2.0',
          },
          { id: 'codex', installedVersion: '0.9.1', latestVersion: '0.9.1' },
        ],
        os: 'darwin',
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
      {
        benchId: 'linux-box',
        name: 'Linux box',
        canUpdate: false,
        harnesses: [
          {
            id: 'claude-code',
            installedVersion: '2.0.5',
            latestVersion: '2.2.0',
          },
        ],
        os: 'linux',
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
      {
        benchId: 'new-bench',
        name: 'New bench',
        canUpdate: false,
        harnesses: [],
        os: null,
        added: [],
        removed: [],
        samplingIntervalSeconds: null,
      },
    ];
  }
}
