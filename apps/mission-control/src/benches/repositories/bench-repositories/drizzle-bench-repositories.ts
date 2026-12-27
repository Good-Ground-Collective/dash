import { DrizzleBenchCommandRepository } from '#src/benches/repositories/bench-commands/bench-command-repository.ts';
import { DrizzleBenchConfigRepository } from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import { DrizzleBenchMetricRollupRepository } from '#src/benches/repositories/bench-metric-rollups/bench-metric-rollup-repository.ts';
import { DrizzleBenchMetricSampleRepository } from '#src/benches/repositories/bench-metric-samples/bench-metric-sample-repository.ts';
import { DrizzleBenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { DrizzlePersonalBenchRepository } from '#src/benches/repositories/personal-benches/personal-bench-repository.ts';
import type { Database } from '#src/platform/services/database/database.ts';

/** Every repository the benches module reads and writes, on one Postgres database. */
export class DrizzleBenchRepositories {
  static on(database: Database) {
    return {
      stateRepository: new DrizzleBenchStateRepository({ database }),
      sampleRepository: new DrizzleBenchMetricSampleRepository({ database }),
      rollupRepository: new DrizzleBenchMetricRollupRepository({ database }),
      configRepository: new DrizzleBenchConfigRepository({ database }),
      commandRepository: new DrizzleBenchCommandRepository({ database }),
      personalBenches: new DrizzlePersonalBenchRepository({ database }),
    };
  }
}
