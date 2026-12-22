import { z } from 'zod';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import {
  TaskBenchNotPairedForTasksError,
  TaskNoBenchError,
} from '#src/tasks/errors.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';

const principalOwnedTaskBenchesPropsSchema = z.object({
  principals: z.custom<Pick<ServicePrincipalRepository, 'listOwnedBy'>>(),
  settings: z.custom<Pick<TaskSettingsRepository, 'get'>>(),
});

export interface OwnedTaskBenches {
  /** The benches the person owns, paired for tasks or not. */
  list(props: { ownerUserId: string }): Promise<ServicePrincipal[]>;
  /** The bench account `benchId` when the person owns it. Rejects with `BenchNotFoundError` for an unknown bench and for another person's, so a bench id cannot be probed, and with `TaskBenchNotPairedForTasksError` for one of theirs that lacks the `bench:tasks` scope. */
  require(props: {
    ownerUserId: string;
    benchId: string;
  }): Promise<ServicePrincipal>;
  /** The bench a task is queued to: `benchId` when given, else the person's default bench. Rejects with `BenchNotFoundError` as `require` does, and with `TaskNoBenchError` when none is given and no default is set. */
  choose(props: {
    ownerUserId: string;
    benchId?: string | undefined;
  }): Promise<ServicePrincipal>;
}

/** The benches a person owns, as their service accounts record: a bench is only ever the person's own, whoever asks for it. */
export class PrincipalOwnedTaskBenches implements OwnedTaskBenches {
  private readonly principals: Pick<ServicePrincipalRepository, 'listOwnedBy'>;
  private readonly settings: Pick<TaskSettingsRepository, 'get'>;

  constructor(props: z.input<typeof principalOwnedTaskBenchesPropsSchema>) {
    const parsed = principalOwnedTaskBenchesPropsSchema.parse(props);
    this.principals = parsed.principals;
    this.settings = parsed.settings;
  }

  async list(props: { ownerUserId: string }): Promise<ServicePrincipal[]> {
    const owned = await this.principals.listOwnedBy(props);
    return owned.filter((principal) => principal.benchId !== null);
  }

  async require(props: {
    ownerUserId: string;
    benchId: string;
  }): Promise<ServicePrincipal> {
    const owned = await this.list({ ownerUserId: props.ownerUserId });
    const bench = owned.find((principal) => principal.id === props.benchId);
    if (bench === undefined) {
      throw new BenchNotFoundError({ benchId: props.benchId });
    }
    if (!bench.scopes.includes('bench:tasks')) {
      throw new TaskBenchNotPairedForTasksError({ benchId: props.benchId });
    }
    return bench;
  }

  async choose(props: {
    ownerUserId: string;
    benchId?: string | undefined;
  }): Promise<ServicePrincipal> {
    const benchId =
      props.benchId ??
      (await this.settings.get(props.ownerUserId))?.defaultBenchId;
    if (benchId === undefined || benchId === null) {
      throw new TaskNoBenchError();
    }
    return this.require({ ownerUserId: props.ownerUserId, benchId });
  }
}
