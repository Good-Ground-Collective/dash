import { z } from 'zod';

import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type {
  BenchHarnessesMessage,
  BenchInfoMessage,
  BenchMetricsMessage,
  BenchMetricsReceipt,
  BenchProcessesMessage,
} from '#src/benches/contracts/bench-report.ts';
import type {
  BenchState,
  BenchStateChange,
} from '#src/benches/contracts/bench-state.ts';
import { BenchRollupBuckets } from '#src/benches/definitions/bench-rollup-buckets/bench-rollup-buckets.ts';
import { BenchMismatchError } from '#src/benches/errors.ts';
import type { BenchMetricSampleRepository } from '#src/benches/repositories/bench-metric-samples/bench-metric-sample-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const callerCheckedBenchReportsPropsSchema = z.object({
  states: z.custom<BenchStateRepository>(),
  samples: z.custom<BenchMetricSampleRepository>(),
  liveEvents: z.custom<LiveEvents>(),
});

export interface BenchReports {
  /** Keeps what the bench says it is. */
  reportInfo(props: {
    caller: AgentCaller;
    benchId: string;
    message: BenchInfoMessage;
  }): Promise<BenchState>;
  /** Stores a sample once per `sampledAt`, so a daemon can resend after an outage. A sample before the raw samples cutoff (`BenchRollupBuckets.rawSamplesCutoff`, shared with pruning and history) is dropped as `expired`. Only a newly stored sample at least as new as the newest already stored counts as the bench being heard from: it sets `lastReportedAt` and publishes `bench.updated`. A `duplicate`, an `expired` sample and an older backlog sample that is stored but not the newest leave the bench state untouched and publish nothing. */
  reportMetrics(props: {
    caller: AgentCaller;
    benchId: string;
    message: BenchMetricsMessage;
  }): Promise<BenchMetricsReceipt>;
  /** Keeps how the watched processes are doing. */
  reportProcesses(props: {
    caller: AgentCaller;
    benchId: string;
    message: BenchProcessesMessage;
  }): Promise<BenchState>;
  /** Keeps the harness versions the daemon found. */
  reportHarnesses(props: {
    caller: AgentCaller;
    benchId: string;
    message: BenchHarnessesMessage;
  }): Promise<BenchState>;
}

/** Accepts reports only from the key of the bench they name, and publishes `bench.updated` to the workspace each time a report that counts is stored. */
export class CallerCheckedBenchReports implements BenchReports {
  private readonly states: BenchStateRepository;
  private readonly samples: BenchMetricSampleRepository;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof callerCheckedBenchReportsPropsSchema>) {
    const parsed = callerCheckedBenchReportsPropsSchema.parse(props);
    this.states = parsed.states;
    this.samples = parsed.samples;
    this.liveEvents = parsed.liveEvents;
  }

  async reportInfo(props: {
    caller: AgentCaller;
    benchId: string;
    message: BenchInfoMessage;
  }): Promise<BenchState> {
    CallerCheckedBenchReports.checkCaller(props);
    return this.store({
      caller: props.caller,
      change: { info: props.message.payload },
    });
  }

  async reportMetrics(props: {
    caller: AgentCaller;
    benchId: string;
    message: BenchMetricsMessage;
  }): Promise<BenchMetricsReceipt> {
    CallerCheckedBenchReports.checkCaller(props);
    const { payload } = props.message;
    const sampledAt = new Date(payload.sampledAt);
    if (sampledAt < BenchRollupBuckets.rawSamplesCutoff(new Date())) {
      return { outcome: 'expired' };
    }

    const newest = await this.samples.latestSampledAt({
      principalId: props.caller.principalId,
    });
    const outcome = await this.samples.record({
      principalId: props.caller.principalId,
      sample: payload,
    });
    if (outcome === 'created' && (newest === null || sampledAt >= newest)) {
      await this.store({ caller: props.caller, change: {} });
    }
    return { outcome };
  }

  async reportProcesses(props: {
    caller: AgentCaller;
    benchId: string;
    message: BenchProcessesMessage;
  }): Promise<BenchState> {
    CallerCheckedBenchReports.checkCaller(props);
    return this.store({
      caller: props.caller,
      change: { processes: props.message.payload },
    });
  }

  async reportHarnesses(props: {
    caller: AgentCaller;
    benchId: string;
    message: BenchHarnessesMessage;
  }): Promise<BenchState> {
    CallerCheckedBenchReports.checkCaller(props);
    return this.store({
      caller: props.caller,
      change: { harnesses: props.message.payload },
    });
  }

  private async store(props: {
    caller: AgentCaller;
    change: BenchStateChange;
  }): Promise<BenchState> {
    const state = await this.states.update({
      principalId: props.caller.principalId,
      reportedAt: new Date(),
      change: props.change,
    });

    this.liveEvents.publish({
      type: 'bench.updated',
      audience: { kind: 'workspace' },
      data: z.json().parse(state),
    });
    return state;
  }

  private static checkCaller(props: {
    caller: AgentCaller;
    benchId: string;
  }): void {
    const { account } = props.caller;
    if (account.kind !== 'bench' || account.benchId !== props.benchId) {
      throw new BenchMismatchError({ named: props.benchId });
    }
  }
}
