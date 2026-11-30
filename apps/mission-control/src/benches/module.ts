import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import { BenchReportsRoutes } from '#src/benches/exposures/bench-reports/bench-reports-routes.ts';
import { BenchesRoutes } from '#src/benches/exposures/benches/benches-routes.ts';
import type { BenchMetricRollupRepository } from '#src/benches/repositories/bench-metric-rollups/bench-metric-rollup-repository.ts';
import type { BenchMetricSampleRepository } from '#src/benches/repositories/bench-metric-samples/bench-metric-sample-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { RollupBoundaryBenchMetricHistory } from '#src/benches/services/bench-metric-history/bench-metric-history.ts';
import { BenchReportRetentionWorkflows } from '#src/benches/services/bench-report-retention-workflows/bench-report-retention-workflows.ts';
import { CallerCheckedBenchReports } from '#src/benches/services/bench-reports/bench-reports.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

const benchesModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  stateRepository: z.custom<BenchStateRepository>(),
  sampleRepository: z.custom<BenchMetricSampleRepository>(),
  rollupRepository: z.custom<BenchMetricRollupRepository>(),
  liveEvents: z.custom<LiveEvents>(),
});

/**
 * Benches: the machines agents run on. A bench's own key reports `bench.info`, `bench.metrics`,
 * `bench.processes` and `bench.harnesses` to `/api/benches/:benchId/...`. Each bench keeps its latest
 * state, served with `GET /api/benches` to signed-in people, who also read its measurements at
 * `GET /api/benches/:benchId/metrics`. Samples are kept at full detail for 48 hours and as 5-minute
 * rollups for 90 days.
 */
export class BenchesModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  private readonly retention: BenchReportRetentionWorkflows;

  constructor(input: z.input<typeof benchesModulePropsSchema>) {
    const props = benchesModulePropsSchema.parse(input);
    this.retention = new BenchReportRetentionWorkflows({
      samples: props.sampleRepository,
      rollups: props.rollupRepository,
    });

    const reportRoutes = new BenchReportsRoutes({
      authentication: props.authentication,
      reports: new CallerCheckedBenchReports({
        states: props.stateRepository,
        samples: props.sampleRepository,
        liveEvents: props.liveEvents,
      }),
    });
    const benchRoutes = new BenchesRoutes({
      states: props.stateRepository,
      history: new RollupBoundaryBenchMetricHistory({
        states: props.stateRepository,
        samples: props.sampleRepository,
        rollups: props.rollupRepository,
      }),
      identity: props.identity,
    });
    this.plugin = async (app) => {
      reportRoutes.register(app);
      benchRoutes.register(app);
    };
  }

  async activate(): Promise<void> {
    await this.retention.activate();
  }

  registerWorkflows(): void {
    this.retention.registerWorkflows();
  }
}
