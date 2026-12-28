import type { BenchConfig } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import { defaultWatchLists } from '#src/benches/definitions/bench-config-defaults/bench-config-defaults.ts';
import type { BenchOperatingSystem } from '#src/benches/definitions/bench-operating-system/bench-operating-system.ts';
import { BenchConfigForbiddenError } from '#src/benches/errors.ts';
import type { BenchConfigRepository } from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import { EffectiveBenchConfig } from '#src/benches/services/effective-bench-config/effective-bench-config.ts';

const storedBenchConfigPullsPropsSchema = z.object({
  repository: z.custom<BenchConfigRepository>(),
});

export interface BenchConfigPulls {
  /** The `bench.config` message for the caller's own bench: what its daemon should watch and how often to sample. Any other key, another bench's or an agent's, is refused with `BenchConfigForbiddenError`. Keeps `os` as the bench's last reported system. */
  pull(props: {
    caller: AgentCaller;
    benchId: string;
    os: BenchOperatingSystem;
  }): Promise<BenchConfig>;
}

export class StoredBenchConfigPulls implements BenchConfigPulls {
  private readonly repository: BenchConfigRepository;

  constructor(props: z.input<typeof storedBenchConfigPullsPropsSchema>) {
    this.repository = storedBenchConfigPullsPropsSchema.parse(props).repository;
  }

  async pull(props: {
    caller: AgentCaller;
    benchId: string;
    os: BenchOperatingSystem;
  }): Promise<BenchConfig> {
    if (
      props.caller.account.kind !== 'bench' ||
      props.caller.account.benchId !== props.benchId
    ) {
      throw new BenchConfigForbiddenError({ named: props.benchId });
    }

    const [stored] = await this.repository.findAll({
      workspaceId: props.caller.workspaceId,
      principalIds: [props.caller.principalId],
    });
    if (stored?.os !== props.os) {
      await this.repository.recordOs({
        workspaceId: props.caller.workspaceId,
        principalId: props.caller.principalId,
        os: props.os,
      });
    }

    const overrides = stored?.overrides ?? EffectiveBenchConfig.noOverrides();
    return {
      schemaVersion: '1.0',
      kind: 'bench.config',
      id: crypto.randomUUID(),
      emittedAt: new Date().toISOString(),
      payload: {
        watchList: EffectiveBenchConfig.watchList({
          defaults: defaultWatchLists[props.os],
          overrides,
        }),
        samplingIntervalSeconds:
          EffectiveBenchConfig.samplingIntervalSeconds(overrides),
      },
    };
  }
}
