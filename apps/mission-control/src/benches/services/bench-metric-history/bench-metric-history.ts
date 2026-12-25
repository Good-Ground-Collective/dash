import { z } from 'zod';

import type { BenchMetricSeries } from '#src/benches/contracts/bench-metrics.ts';
import { BenchRollupBuckets } from '#src/benches/definitions/bench-rollup-buckets/bench-rollup-buckets.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import type { BenchMetricRollupRepository } from '#src/benches/repositories/bench-metric-rollups/bench-metric-rollup-repository.ts';
import type { BenchMetricSampleRepository } from '#src/benches/repositories/bench-metric-samples/bench-metric-sample-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';

const rollupBoundaryBenchMetricHistoryPropsSchema = z.object({
  states: z.custom<Pick<BenchStateRepository, 'find'>>(),
  samples: z.custom<Pick<BenchMetricSampleRepository, 'listBetween'>>(),
  rollups: z.custom<Pick<BenchMetricRollupRepository, 'listStartingBetween'>>(),
});

export interface BenchMetricHistory {
  /** What the workspace's bench measured from `from` to `to`. The last 48 hours come as full-detail samples and anything earlier as 5-minute rollups, so the two never overlap: rollups stop at the raw samples cutoff, the first window boundary at or after 48 hours ago. Rejects with `BenchNotFoundError` for an unknown bench and for another workspace's. */
  between(props: {
    workspaceId: string;
    benchId: string;
    from: Date;
    to: Date;
  }): Promise<BenchMetricSeries>;
}

export class RollupBoundaryBenchMetricHistory implements BenchMetricHistory {
  private readonly states: Pick<BenchStateRepository, 'find'>;
  private readonly samples: Pick<BenchMetricSampleRepository, 'listBetween'>;
  private readonly rollups: Pick<
    BenchMetricRollupRepository,
    'listStartingBetween'
  >;

  constructor(
    props: z.input<typeof rollupBoundaryBenchMetricHistoryPropsSchema>,
  ) {
    const parsed = rollupBoundaryBenchMetricHistoryPropsSchema.parse(props);
    this.states = parsed.states;
    this.samples = parsed.samples;
    this.rollups = parsed.rollups;
  }

  async between(props: {
    workspaceId: string;
    benchId: string;
    from: Date;
    to: Date;
  }): Promise<BenchMetricSeries> {
    const bench = { workspaceId: props.workspaceId, benchId: props.benchId };
    if ((await this.states.find(bench)) === null) {
      throw new BenchNotFoundError({ benchId: props.benchId });
    }

    const boundary = BenchRollupBuckets.rawSamplesCutoff(new Date());
    const rawFrom = new Date(
      Math.max(props.from.getTime(), boundary.getTime()),
    );
    const rollupBefore = new Date(
      Math.min(props.to.getTime(), boundary.getTime()),
    );

    const samples =
      rawFrom <= props.to
        ? await this.samples.listBetween({
            ...bench,
            from: rawFrom,
            until: props.to,
          })
        : [];
    const rollups =
      props.from < rollupBefore
        ? await this.rollups.listStartingBetween({
            ...bench,
            from: BenchRollupBuckets.startOf(props.from),
            before: rollupBefore,
          })
        : [];

    return {
      benchId: props.benchId,
      from: props.from.toISOString(),
      to: props.to.toISOString(),
      samples,
      rollups,
    };
  }
}
