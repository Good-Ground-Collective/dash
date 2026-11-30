import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import {
  benchRollupRetentionDays,
  benchSampleRetentionHours,
} from '#src/benches/definitions/bench-retention/bench-retention.ts';
import { BenchRollupBuckets } from '#src/benches/definitions/bench-rollup-buckets/bench-rollup-buckets.ts';
import { BenchReportRetentionNotRegisteredError } from '#src/benches/errors.ts';
import type { BenchMetricRollupRepository } from '#src/benches/repositories/bench-metric-rollups/bench-metric-rollup-repository.ts';
import type { BenchMetricSampleRepository } from '#src/benches/repositories/bench-metric-samples/bench-metric-sample-repository.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

const scheduleName = 'bench-report-retention-five-minutes';
const hourMilliseconds = 60 * 60 * 1000;
const dayMilliseconds = 24 * hourMilliseconds;

const benchReportRetentionWorkflowsPropsSchema = z.object({
  samples: z.custom<Pick<BenchMetricSampleRepository, 'deleteSampledBefore'>>(),
  rollups:
    z.custom<
      Pick<
        BenchMetricRollupRepository,
        'rollUpFinished' | 'deleteStartingBefore'
      >
    >(),
  sampleRetentionHours: z.int().positive().default(benchSampleRetentionHours),
  rollupRetentionDays: z.int().positive().default(benchRollupRetentionDays),
});

type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/** What one run did. */
export interface BenchReportRetentionOutcome {
  windowsRolledUp: number;
  samplesDeleted: number;
  rollupsDeleted: number;
}

/** Every five minutes, writes the rollup of each 5-minute window that has finished and then deletes raw samples older than 48 hours and rollups older than 90 days. Rolling up comes first, so a sample is always in a rollup before it can be pruned. A window rolled up before a late sample arrived is rewritten on the run after it arrives. */
export class BenchReportRetentionWorkflows implements WorkflowModule {
  private readonly samples: Pick<
    BenchMetricSampleRepository,
    'deleteSampledBefore'
  >;
  private readonly rollups: Pick<
    BenchMetricRollupRepository,
    'rollUpFinished' | 'deleteStartingBefore'
  >;
  private readonly sampleRetentionHours: number;
  private readonly rollupRetentionDays: number;
  private scheduled: ScheduledWorkflow | null = null;

  constructor(props: z.input<typeof benchReportRetentionWorkflowsPropsSchema>) {
    const parsed = benchReportRetentionWorkflowsPropsSchema.parse(props);
    this.samples = parsed.samples;
    this.rollups = parsed.rollups;
    this.sampleRetentionHours = parsed.sampleRetentionHours;
    this.rollupRetentionDays = parsed.rollupRetentionDays;
  }

  /** Rolls up, then prunes, as one run of the schedule does. */
  async run(props: { now: Date }): Promise<BenchReportRetentionOutcome> {
    const windowsRolledUp = await this.rollUp(props);
    return { windowsRolledUp, ...(await this.prune(props)) };
  }

  /** Writes the rollup of every window that ended by `now`. The window `now` falls in is still open and waits for a later run. */
  async rollUp(props: { now: Date }): Promise<number> {
    return this.rollups.rollUpFinished({
      before: BenchRollupBuckets.startOf(props.now),
      rolledUpAt: props.now,
    });
  }

  /** Deletes samples taken more than the sample retention before `now` and rollups of windows that started more than the rollup retention before it. */
  async prune(props: {
    now: Date;
  }): Promise<Omit<BenchReportRetentionOutcome, 'windowsRolledUp'>> {
    return {
      samplesDeleted: await this.samples.deleteSampledBefore({
        cutoff: new Date(
          props.now.getTime() - this.sampleRetentionHours * hourMilliseconds,
        ),
      }),
      rollupsDeleted: await this.rollups.deleteStartingBefore({
        cutoff: new Date(
          props.now.getTime() - this.rollupRetentionDays * dayMilliseconds,
        ),
      }),
    };
  }

  async activate(): Promise<void> {
    if (this.scheduled === null) {
      throw new BenchReportRetentionNotRegisteredError();
    }
    await DBOS.applySchedules([
      { scheduleName, workflowFn: this.scheduled, schedule: '0 */5 * * * *' },
    ]);
  }

  registerWorkflows(): void {
    this.scheduled = DBOS.registerWorkflow(
      async (firedAt: Date) => {
        const windowsRolledUp = await DBOS.runStep(
          () => this.rollUp({ now: firedAt }),
          { name: 'benchMetricsRollUpFinished' },
        );
        const outcome = await DBOS.runStep(() => this.prune({ now: firedAt }), {
          name: 'benchReportsDeleteExpired',
        });
        DBOS.logger.info(
          `Rolled up ${windowsRolledUp} bench metric windows; deleted ${outcome.samplesDeleted} samples and ${outcome.rollupsDeleted} rollups past retention`,
        );
      },
      { name: 'benchReportRetention' },
    );
  }
}
