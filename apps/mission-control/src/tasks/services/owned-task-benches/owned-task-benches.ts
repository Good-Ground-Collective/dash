import { z } from 'zod';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { PersonalBench } from '#src/benches/definitions/personal-bench/personal-bench.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import {
  TaskBenchNotPairedForTasksError,
  TaskBenchPersonalError,
  TaskNoBenchError,
} from '#src/tasks/errors.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';

const principalOwnedTaskBenchesPropsSchema = z.object({
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
  settings: z.custom<Pick<TaskSettingsRepository, 'get'>>(),
});

/** A person asking to put work on a bench, and whose work it is: its original starter, who may not be the person asking. */
export type TaskBenchRequest = TaskRequester & { workOwnerId: string };

export interface OwnedTaskBenches {
  /** The benches of the workspace, whoever paired them, with the task permission or not. */
  list(props: TaskRequester): Promise<ServicePrincipal[]>;
  /** The bench account `benchId` when `list` holds it. Rejects with `BenchNotFoundError` for any other, so a bench id cannot be probed, with `TaskBenchNotPairedForTasksError` for one that lacks the `bench:tasks` scope, and with `TaskBenchPersonalError` for a Personal one that the work's owner did not pair. */
  require(
    props: TaskBenchRequest & { benchId: string },
  ): Promise<ServicePrincipal>;
  /** The bench a task is queued to: `benchId` when given, else the default bench of the person asking. Rejects as `require` does, and with `TaskNoBenchError` when none is given and they have no default there, which a default that is Personal against the work's owner counts as. */
  choose(
    props: TaskBenchRequest & { benchId?: string | undefined },
  ): Promise<ServicePrincipal>;
}

/** The benches of a workspace, as their service accounts record. Any member may queue work to any of them, except that a Personal one takes only its pairer's work. */
export class PrincipalOwnedTaskBenches implements OwnedTaskBenches {
  private readonly principals: Pick<
    ServicePrincipalRepository,
    'listInWorkspace'
  >;
  private readonly settings: Pick<TaskSettingsRepository, 'get'>;

  constructor(props: z.input<typeof principalOwnedTaskBenchesPropsSchema>) {
    const parsed = principalOwnedTaskBenchesPropsSchema.parse(props);
    this.principals = parsed.principals;
    this.settings = parsed.settings;
  }

  async list(props: TaskRequester): Promise<ServicePrincipal[]> {
    const principals = await this.principals.listInWorkspace({
      workspaceId: props.workspaceId,
    });
    return principals.filter((principal) => principal.benchId !== null);
  }

  async require(
    props: TaskBenchRequest & { benchId: string },
  ): Promise<ServicePrincipal> {
    const benches = await this.list(props);
    const bench = benches.find((principal) => principal.id === props.benchId);
    if (bench === undefined) {
      throw new BenchNotFoundError({ benchId: props.benchId });
    }
    if (!bench.scopes.includes('bench:tasks')) {
      throw new TaskBenchNotPairedForTasksError({ benchId: props.benchId });
    }
    if (PersonalBench.refuses({ bench, workOwnerId: props.workOwnerId })) {
      throw new TaskBenchPersonalError({ benchId: props.benchId });
    }
    return bench;
  }

  async choose(
    props: TaskBenchRequest & { benchId?: string | undefined },
  ): Promise<ServicePrincipal> {
    const benchId = props.benchId ?? (await this.defaultIn(props));
    if (benchId === undefined) {
      throw new TaskNoBenchError();
    }
    return this.require({ ...props, benchId });
  }

  private async defaultIn(
    props: TaskBenchRequest,
  ): Promise<string | undefined> {
    const settings = await this.settings.get({
      ownerUserId: props.userId,
      workspaceId: props.workspaceId,
    });
    const benches = await this.list(props);
    const chosen = benches.find(
      (bench) => bench.id === settings?.defaultBenchId,
    );
    return chosen === undefined ||
      PersonalBench.refuses({ bench: chosen, workOwnerId: props.workOwnerId })
      ? undefined
      : chosen.id;
  }
}
