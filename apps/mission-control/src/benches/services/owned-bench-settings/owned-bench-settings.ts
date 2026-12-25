import { z } from 'zod';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type {
  BenchConfigOverrides,
  BenchSettings,
} from '#src/benches/contracts/bench-config.ts';
import {
  defaultSamplingIntervalSeconds,
  defaultWatchLists,
} from '#src/benches/definitions/bench-config-defaults/bench-config-defaults.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import type {
  BenchConfigRecord,
  BenchConfigRepository,
} from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import { EffectiveBenchConfig } from '#src/benches/services/effective-bench-config/effective-bench-config.ts';

const repositoryOwnedBenchSettingsPropsSchema = z.object({
  repository: z.custom<BenchConfigRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
});

export interface OwnedBenchSettings {
  /** The settings of every bench in the workspace, oldest account first. */
  list(props: { workspaceId: string }): Promise<BenchSettings[]>;
  /** The settings of one bench. Rejects with `BenchNotFoundError` for an unknown bench and for another workspace's. */
  find(props: { workspaceId: string; benchId: string }): Promise<BenchSettings>;
  /** Replaces the bench's overrides and answers its settings afterwards. Rejects with `BenchNotFoundError` as `find` does. */
  change(props: {
    workspaceId: string;
    benchId: string;
    overrides: BenchConfigOverrides;
  }): Promise<BenchSettings>;
}

/** Bench settings for the benches of a workspace, which any member may change. A bench that hasn't reported its OS shows no watch list, because its defaults depend on it. */
export class RepositoryOwnedBenchSettings implements OwnedBenchSettings {
  private readonly repository: BenchConfigRepository;
  private readonly principals: Pick<
    ServicePrincipalRepository,
    'listInWorkspace'
  >;

  constructor(props: z.input<typeof repositoryOwnedBenchSettingsPropsSchema>) {
    const parsed = repositoryOwnedBenchSettingsPropsSchema.parse(props);
    this.repository = parsed.repository;
    this.principals = parsed.principals;
  }

  async list(props: { workspaceId: string }): Promise<BenchSettings[]> {
    const benches = await this.benchesIn(props);
    const records = await this.repository.findAll({
      principalIds: benches.map((bench) => bench.id),
    });
    return benches.map((bench) =>
      RepositoryOwnedBenchSettings.settings({
        bench,
        record: records.find((record) => record.principalId === bench.id),
      }),
    );
  }

  async find(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<BenchSettings> {
    const bench = await this.benchIn(props);
    const [record] = await this.repository.findAll({
      principalIds: [bench.id],
    });
    return RepositoryOwnedBenchSettings.settings({ bench, record });
  }

  async change(props: {
    workspaceId: string;
    benchId: string;
    overrides: BenchConfigOverrides;
  }): Promise<BenchSettings> {
    const bench = await this.benchIn(props);
    await this.repository.saveOverrides({
      principalId: bench.id,
      overrides: props.overrides,
    });
    return this.find(props);
  }

  private async benchesIn(props: {
    workspaceId: string;
  }): Promise<ServicePrincipal[]> {
    const principals = await this.principals.listInWorkspace(props);
    return principals.filter((principal) => principal.benchId !== null);
  }

  private async benchIn(props: {
    workspaceId: string;
    benchId: string;
  }): Promise<ServicePrincipal> {
    const benches = await this.benchesIn(props);
    const bench = benches.find(
      (candidate) => candidate.benchId === props.benchId,
    );
    if (bench === undefined) {
      throw new BenchNotFoundError({ benchId: props.benchId });
    }
    return bench;
  }

  private static settings(props: {
    bench: ServicePrincipal;
    record: BenchConfigRecord | undefined;
  }): BenchSettings {
    const os = props.record?.os ?? null;
    const overrides =
      props.record?.overrides ?? EffectiveBenchConfig.noOverrides();
    return {
      benchId: props.bench.benchId ?? '',
      name: props.bench.name,
      os,
      defaults: {
        watchList: os === null ? null : [...defaultWatchLists[os]],
        samplingIntervalSeconds: defaultSamplingIntervalSeconds,
      },
      overrides,
      effective: {
        watchList:
          os === null
            ? null
            : EffectiveBenchConfig.watchList({
                defaults: defaultWatchLists[os],
                overrides,
              }),
        samplingIntervalSeconds:
          EffectiveBenchConfig.samplingIntervalSeconds(overrides),
      },
    };
  }
}
