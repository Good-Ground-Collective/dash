import { z } from 'zod';
import { stubViewer } from '#support/stub-request.ts';
import { BenchToolingStub } from './bench-tooling-stub.ts';
import { type StubBench, StubBenches } from './stub-benches.ts';

export interface BenchesStubAnswer {
  status: number;
  body: object | null;
}

interface StubUpdate {
  benchId: string;
  harnessId: string;
  commandId: string;
  status: 'pending' | 'succeeded' | 'failed';
  versionAfter: string | null;
  outputTail: string | null;
}

/** An update the stub finished: the bench's harness now has `version`. */
export interface StubCompletedUpdate {
  benchId: string;
  harnessId: string;
  version: string;
}

const defaultWatchLists = {
  darwin: ['herdr', 'claude', 'codex', 'docker'],
  linux: ['claude', 'codex'],
};

const updateRequestSchema = z.object({ harnessId: z.string().min(1) });

const personalRequestSchema = z.object({ personal: z.boolean() });

const renameSchema = z.object({ name: z.string().min(1) });

const overridesSchema = z.object({
  added: z.array(z.string().min(1).max(256)),
  removed: z.array(z.string().min(1).max(256)),
  samplingIntervalSeconds: z.int().min(1).max(3600).nullable(),
});

/**
 * Mission Control's `/api/benches` settings routes for the e2e tests' one person, in memory. It
 * starts with `studio-mac`, which has reported macOS and was paired for harness updates,
 * `linux-box`, which has reported Linux and was not, and `new-bench`, which has not reported and
 * was not. The person paired `studio-mac`, which is Shared, and `new-bench`, which is Personal;
 * someone else paired `linux-box`. Claude Code is behind on the benches that have it, and Codex is current. Asking for an
 * update records a pending one, which stays pending until `POST /api/benches/__stub/complete-update`
 * finishes every pending update and installs the latest version.
 * `POST /api/benches/__stub/refuse` makes changes, and update requests, answer 503 until the next reset.
 * `POST /api/benches/__stub/others-working` makes marking a bench Personal answer 409 until the next reset.
 * `POST /api/benches/__stub/rename` with `{ name }` renames `studio-mac` until the next reset.
 * `POST /api/benches/__stub/withhold-updates` makes reads of a bench's harness updates answer 503 until the next reset.
 */
export class BenchesStub {
  private benches = StubBenches.seed();
  private refusing = false;
  private withholdingUpdates = false;
  private othersWorking = false;
  private updates = new Map<string, StubUpdate>();
  private readonly tooling = new BenchToolingStub();

  reset(): void {
    this.benches = StubBenches.seed();
    this.refusing = false;
    this.withholdingUpdates = false;
    this.othersWorking = false;
    this.updates = new Map();
    this.tooling.reset();
  }

  /** Finishes each pending update as succeeded with the harness at its latest version, and answers what changed. */
  completeUpdates(): StubCompletedUpdate[] {
    const completed: StubCompletedUpdate[] = [];
    for (const update of this.updates.values()) {
      const { benchId } = update;
      if (update.status !== 'pending') continue;
      if (BenchToolingStub.isAction(update.harnessId)) {
        this.tooling.complete({ benchId, action: update.harnessId });
        update.status = 'succeeded';
        continue;
      }
      const harness = this.benches
        .find((bench) => bench.benchId === benchId)
        ?.harnesses.find(({ id }) => id === update.harnessId);
      if (harness === undefined) continue;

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

  /** Ends each pending update as failed, with the step that failed and what it printed. */
  failUpdates(): void {
    for (const update of this.updates.values()) {
      if (update.status !== 'pending') continue;
      update.status = 'failed';
      update.outputTail = [
        'Error: Failed to update plugin "flight-rules@flight-rules"',
        'claude plugin update flight-rules@flight-rules: exit status 1',
      ].join('\n');
    }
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
    if (props.pathname === '/api/benches/__stub/withhold-updates') {
      this.withholdingUpdates = true;
      return { status: 204, body: null };
    }
    if (props.pathname === '/api/benches/__stub/others-working') {
      this.othersWorking = true;
      return { status: 204, body: null };
    }
    if (props.pathname === '/api/benches/__stub/rename') {
      return this.rename(props.body);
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

    const toolingFor = /^\/api\/benches\/([^/]+)\/tooling$/u.exec(
      props.pathname,
    )?.[1];
    if (props.method === 'GET' && toolingFor !== undefined) {
      const view = this.tooling.view(decodeURIComponent(toolingFor));
      return view === null
        ? { status: 404, body: { code: 'BENCH_NOT_FOUND' } }
        : { status: 200, body: view };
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

    return props.method === 'PUT'
      ? this.put(props)
      : { status: 404, body: { code: 'NOT_FOUND' } };
  }

  private put(props: { pathname: string; body: string }): BenchesStubAnswer {
    const [, encoded, setting] =
      /^\/api\/benches\/([^/]+)\/(personal|settings)$/u.exec(props.pathname) ??
      [];
    if (encoded === undefined) {
      return { status: 404, body: { code: 'NOT_FOUND' } };
    }

    const asked = { benchId: decodeURIComponent(encoded), body: props.body };
    return setting === 'personal'
      ? this.setPersonal(asked)
      : this.change(asked);
  }

  private requested(benchId: string, harnessId: string) {
    const update = this.updates.get(`${benchId}/${harnessId}`);
    return update !== undefined
      ? {
          commandId: update.commandId,
          harnessId,
          status: update.status,
          requestedAt: new Date().toISOString(),
          completedAt:
            update.status === 'pending' ? null : new Date().toISOString(),
          exitStatus:
            update.status === 'pending'
              ? null
              : update.status === 'failed'
                ? 1
                : 0,
          outputTail: update.outputTail,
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
      this.updates.set(`${props.benchId}/${parsed.data.harnessId}`, {
        benchId: props.benchId,
        harnessId: parsed.data.harnessId,
        commandId: '4d2f3f9e-0000-4000-8000-000000000000',
        status: 'pending',
        versionAfter: null,
        outputTail: null,
      });
      return {
        status: 201,
        body: this.requested(props.benchId, parsed.data.harnessId),
      };
    }

    if (this.withholdingUpdates) {
      return { status: 503, body: { code: 'UNAVAILABLE' } };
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
        actions: ['bench-daemon', 'claude-plugins'].map((id) => ({
          id,
          latestCommand: this.requested(props.benchId, id),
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

  private rename(body: string): BenchesStubAnswer {
    const { name } = renameSchema.parse(JSON.parse(body));
    for (const bench of this.benches) {
      if (bench.benchId === 'studio-mac') bench.name = name;
    }

    return { status: 204, body: null };
  }

  private setPersonal(props: {
    benchId: string;
    body: string;
  }): BenchesStubAnswer {
    const bench = this.benches.find(({ benchId }) => benchId === props.benchId);
    if (bench === undefined) {
      return { status: 404, body: { code: 'BENCH_NOT_FOUND' } };
    }
    const parsed = personalRequestSchema.safeParse(JSON.parse(props.body));
    if (!parsed.success) {
      return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
    }
    if (bench.pairerUserId !== stubViewer.id) {
      return { status: 403, body: { code: 'BENCH_PAIRER_ONLY' } };
    }
    if (parsed.data.personal && this.othersWorking) {
      return { status: 409, body: { code: 'BENCH_HAS_OTHERS_WORK' } };
    }
    bench.personal = parsed.data.personal;
    return { status: 200, body: this.settings(bench) };
  }

  private settings(bench: StubBench) {
    const defaults = bench.os === null ? null : defaultWatchLists[bench.os];
    return {
      benchId: bench.benchId,
      name: bench.name,
      pairerUserId: bench.pairerUserId,
      personal: bench.personal,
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
}
