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
import {
  BenchHasOthersWorkError,
  BenchNotFoundError,
  BenchPairerOnlyError,
} from '#src/benches/errors.ts';
import type {
  BenchConfigRecord,
  BenchConfigRepository,
} from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import type { PersonalBenchRepository } from '#src/benches/repositories/personal-benches/personal-bench-repository.ts';
import { EffectiveBenchConfig } from '#src/benches/services/effective-bench-config/effective-bench-config.ts';

const repositoryOwnedBenchSettingsPropsSchema = z.object({
  repository: z.custom<BenchConfigRepository>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
  personalBenches: z.custom<PersonalBenchRepository>(),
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
  /** Marks the bench Personal or Shared for `userId` and answers its settings afterwards. Rejects with `BenchNotFoundError` as `find` does, with `BenchPairerOnlyError` when `userId` did not pair the bench, and with `BenchHasOthersWorkError` when it can't turn Personal because another person's work on it is unfinished. */
  setPersonal(props: {
    workspaceId: string;
    benchId: string;
    userId: string;
    personal: boolean;
  }): Promise<BenchSettings>;
}

/** Bench settings for the benches of a workspace, which any member may change, apart from whether a bench is Personal, which is its pairer's alone. A bench that hasn't reported its OS shows no watch list, because its defaults depend on it. */
export class RepositoryOwnedBenchSettings implements OwnedBenchSettings {
  private readonly repository: BenchConfigRepository;
  private readonly principals: Pick<
    ServicePrincipalRepository,
    'listInWorkspace'
  >;
  private readonly personalBenches: PersonalBenchRepository;

  constructor(props: z.input<typeof repositoryOwnedBenchSettingsPropsSchema>) {
    const parsed = repositoryOwnedBenchSettingsPropsSchema.parse(props);
    this.repository = parsed.repository;
    this.principals = parsed.principals;
    this.personalBenches = parsed.personalBenches;
  }

  async list(props: { workspaceId: string }): Promise<BenchSettings[]> {
    const benches = await this.benchesIn(props);
    const records = await this.repository.findAll({
      workspaceId: props.workspaceId,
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
      workspaceId: props.workspaceId,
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
      workspaceId: props.workspaceId,
      principalId: bench.id,
      overrides: props.overrides,
    });
    return this.find(props);
  }

  async setPersonal(props: {
    workspaceId: string;
    benchId: string;
    userId: string;
    personal: boolean;
  }): Promise<BenchSettings> {
    const bench = await this.benchIn(props);
    if (bench.ownerUserId !== props.userId) {
      throw new BenchPairerOnlyError({ benchId: props.benchId });
    }

    const change = await this.personalBenches.change({
      workspaceId: props.workspaceId,
      principalId: bench.id,
      personal: props.personal,
    });
    if (change === 'others_work_unfinished') {
      throw new BenchHasOthersWorkError({ benchId: props.benchId });
    }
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
      pairerUserId: props.bench.ownerUserId,
      personal: props.bench.personal,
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
