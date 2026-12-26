import type {
  BenchMetricSample,
  BenchState,
} from '#lib/api/benches/bench-state-contracts.ts';

/** A bench as the Benches pages show it: what it last reported, and its newest resource sample. */
export interface BenchOverview {
  state: BenchState;
  /** `null` when the bench sent no sample lately. */
  latest: BenchMetricSample | null;
  /** Seconds between the bench's samples. `null` when Mission Control didn't send it, which is judged as the default. */
  samplingIntervalSeconds: number | null;
}

/** What the page got from Mission Control: the benches, `no-active-workspace` for a person who has none, or `failed` when they couldn't be read. */
export type BenchOverviewsState =
  | { status: 'loaded'; benches: BenchOverview[] }
  | { status: 'no-active-workspace' }
  | { status: 'failed' };
