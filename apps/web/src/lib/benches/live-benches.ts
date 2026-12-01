import { createSubscriber } from 'svelte/reactivity';
import { z } from 'zod';
import type { BenchSettingsClient } from '#lib/api/benches/bench-settings.ts';
import type { BenchState } from '#lib/api/benches/bench-state-contracts.ts';
import type { BenchReads } from '#lib/api/benches/http-benches.ts';
import { BenchLiveEvents } from '#lib/benches/bench-live-events.ts';
import type { BenchOverview } from '#lib/benches/bench-overview.ts';
import { BenchSamplingIntervals } from '#lib/benches/freshness/bench-sampling-intervals.ts';
import { LatestBenchSample } from '#lib/benches/latest-bench-sample.ts';
import type { LiveEventStream } from '#lib/live/live-event-stream.ts';

export const liveBenchesPropsSchema = z.object({
  initial: z
    .custom<readonly BenchOverview[]>((value) => Array.isArray(value))
    .describe('The benches the page was rendered with.'),
  loaded: z
    .boolean()
    .describe('False when the page could not read the benches.'),
  stream: z.custom<LiveEventStream>(
    (value) => value instanceof Object && 'subscribe' in value,
  ),
  reads: z.custom<BenchReads>(
    (value) => value instanceof Object && 'list' in value,
  ),
  settings: z
    .custom<Pick<BenchSettingsClient, 'list'>>(
      (value) => value instanceof Object && 'list' in value,
    )
    .optional()
    .describe(
      'Where each bench’s sampling interval is read. Without it every bench is judged by the default windows.',
    ),
  benchId: z
    .string()
    .optional()
    .describe('Follow only this bench, for a page about one.'),
});

export type LiveBenchesProps = z.input<typeof liveBenchesPropsSchema>;

/** The benches as the Benches pages show them. Read `benches` and `loaded` inside a reactive scope. */
export interface BenchFeed {
  readonly benches: readonly BenchOverview[];
  /** False until the benches have been read once, so a failed first read shows as a notice rather than as an empty page. */
  readonly loaded: boolean;
  /** Follows Mission Control's live events until the returned function is called. */
  start(): () => void;
}

/** Keeps the benches current from `bench.updated`, which carries what a bench reported but not its use, so each event also reads that bench's newest sample. Reads everything again whenever the connection opens so reports missed in between don't leave it stale. */
export class LiveBenches implements BenchFeed {
  private readonly stream: LiveEventStream;
  private readonly reads: BenchReads;
  private readonly settings: Pick<BenchSettingsClient, 'list'> | undefined;
  private readonly benchId: string | undefined;
  private readonly changed = new Set<() => void>();
  private readonly track = createSubscriber((update) => this.onChange(update));
  private held: BenchOverview[];
  private read: boolean;

  constructor(props: LiveBenchesProps) {
    const valid = liveBenchesPropsSchema.parse(props);
    this.stream = valid.stream;
    this.reads = valid.reads;
    this.settings = valid.settings;
    this.benchId = valid.benchId;
    this.held = [...valid.initial];
    this.read = valid.loaded;
  }

  get benches(): readonly BenchOverview[] {
    this.track();
    return this.held;
  }

  get loaded(): boolean {
    this.track();
    return this.read;
  }

  /** Calls `listener` whenever the benches or `loaded` change, until the returned function is called. */
  onChange(listener: () => void): () => void {
    this.changed.add(listener);
    return () => {
      this.changed.delete(listener);
    };
  }

  start(): () => void {
    return this.stream.subscribe({
      definition: BenchLiveEvents.UPDATED,
      onEvent: (state) => {
        if (!this.follows(state)) return;
        const isNew = !this.holds(state.benchId);
        this.adopt(state);
        void (isNew
          ? this.followNewBench(state.benchId)
          : this.refreshSample(state.benchId));
      },
      onOpen: () => void this.resync(),
    });
  }

  /** Adopts a bench's changed sampling interval and reads its sample again over the matching window. */
  followInterval(benchId: string, seconds: number): void {
    const held = this.held.find((bench) => bench.state.benchId === benchId);
    if (held === undefined || held.samplingIntervalSeconds === seconds) return;

    this.held = this.held.map((bench) =>
      bench === held ? { ...bench, samplingIntervalSeconds: seconds } : bench,
    );
    this.notify();
    void this.refreshSample(benchId);
  }

  private follows(state: BenchState): boolean {
    return this.benchId === undefined || state.benchId === this.benchId;
  }

  private holds(benchId: string): boolean {
    return this.held.some((bench) => bench.state.benchId === benchId);
  }

  private adopt(state: BenchState): void {
    const known = this.held.find(
      (bench) => bench.state.benchId === state.benchId,
    );
    if (known !== undefined && LiveBenches.newer(known.state, state)) return;

    this.held =
      known === undefined
        ? [...this.held, { state, latest: null, samplingIntervalSeconds: null }]
        : this.held.map((bench) =>
            bench === known ? { ...bench, state } : bench,
          );
    this.notify();
  }

  /** Learns each held bench's sampling interval from its settings. A read that fails leaves the intervals as they are. */
  private async refreshIntervals(): Promise<void> {
    if (this.settings === undefined) return;
    let intervals: Map<string, number>;
    try {
      intervals = BenchSamplingIntervals.from(await this.settings.list());
    } catch {
      return;
    }

    this.held = this.held.map((bench) => ({
      ...bench,
      samplingIntervalSeconds:
        intervals.get(bench.state.benchId) ?? bench.samplingIntervalSeconds,
    }));
    this.notify();
  }

  private async refreshSample(benchId: string): Promise<void> {
    const held = this.held.find((bench) => bench.state.benchId === benchId);
    const latest = await LatestBenchSample.read({
      reads: this.reads,
      benchId,
      samplingIntervalSeconds: held?.samplingIntervalSeconds ?? null,
    });
    if (latest === null) return;

    const current = this.held.find((bench) => bench.state.benchId === benchId);
    if (
      current?.latest != null &&
      Date.parse(current.latest.sampledAt) > Date.parse(latest.sampledAt)
    ) {
      return;
    }

    this.held = this.held.map((bench) =>
      bench.state.benchId === benchId ? { ...bench, latest } : bench,
    );
    this.notify();
  }

  /** A bench seen for the first time has no interval yet, so its settings are read before its sample window is chosen. */
  private async followNewBench(benchId: string): Promise<void> {
    await this.refreshIntervals();
    await this.refreshSample(benchId);
  }

  /** A read that fails leaves the benches as they are. A bench whose held state is newer than the one read keeps the held one. */
  private async resync(): Promise<void> {
    let listed: BenchState[];
    try {
      listed = (await this.reads.list()).filter((state) => this.follows(state));
    } catch {
      return;
    }

    for (const state of listed) this.adopt(state);
    this.read = true;
    this.notify();
    await this.refreshIntervals();
    await Promise.all(listed.map((state) => this.refreshSample(state.benchId)));
  }

  private notify(): void {
    for (const update of this.changed) update();
  }

  private static newer(held: BenchState, incoming: BenchState): boolean {
    if (held.lastReportedAt === null || incoming.lastReportedAt === null) {
      return false;
    }
    return (
      Date.parse(held.lastReportedAt) > Date.parse(incoming.lastReportedAt)
    );
  }
}
