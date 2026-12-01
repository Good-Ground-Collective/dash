import type {
  BenchMetricSample,
  BenchState,
} from '#lib/api/benches/bench-state-contracts.ts';

/** A bench as the Benches pages show it: what it last reported, and its newest resource sample. */
export interface BenchOverview {
  state: BenchState;
  /** `null` when the bench sent no sample lately. */
  latest: BenchMetricSample | null;
}

/** What the page got from Mission Control: the benches, or `failed` when they couldn't be read. */
export type BenchOverviewsState =
  { status: 'loaded'; benches: BenchOverview[] } | { status: 'failed' };
