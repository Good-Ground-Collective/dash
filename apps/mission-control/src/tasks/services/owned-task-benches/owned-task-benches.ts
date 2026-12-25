import { z } from 'zod';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import {
  TaskBenchNotPairedForTasksError,
  TaskNoBenchError,
} from '#src/tasks/errors.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';

const principalOwnedTaskBenchesPropsSchema = z.object({
  principals: z.custom<Pick<ServicePrincipalRepository, 'listInWorkspace'>>(),
  settings: z.custom<Pick<TaskSettingsRepository, 'get'>>(),
});

export interface OwnedTaskBenches {
  /** The benches of the workspace that the person paired, with the task permission or not. */
  list(props: TaskRequester): Promise<ServicePrincipal[]>;
  /** The bench account `benchId` when `list` holds it. Rejects with `BenchNotFoundError` for any other, so a bench id cannot be probed, and with `TaskBenchNotPairedForTasksError` for one that lacks the `bench:tasks` scope. */
  require(
    props: TaskRequester & { benchId: string },
  ): Promise<ServicePrincipal>;
  /** The bench a task is queued to: `benchId` when given, else the person's default bench when it is in the workspace. Rejects with `BenchNotFoundError` as `require` does, and with `TaskNoBenchError` when none is given and no default is in the workspace. */
  choose(
    props: TaskRequester & { benchId?: string | undefined },
  ): Promise<ServicePrincipal>;
}

/** The benches a person paired in a workspace, as their service accounts record. A colleague's bench is left out although the workspace shares it, because tasks are still written only to their owner's own benches. */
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
    return principals.filter(
      (principal) =>
        principal.benchId !== null &&
        principal.ownerUserId === props.ownerUserId,
    );
  }

  async require(
    props: TaskRequester & { benchId: string },
  ): Promise<ServicePrincipal> {
    const owned = await this.list(props);
    const bench = owned.find((principal) => principal.id === props.benchId);
    if (bench === undefined) {
      throw new BenchNotFoundError({ benchId: props.benchId });
    }
    if (!bench.scopes.includes('bench:tasks')) {
      throw new TaskBenchNotPairedForTasksError({ benchId: props.benchId });
    }
    return bench;
  }

  async choose(
    props: TaskRequester & { benchId?: string | undefined },
  ): Promise<ServicePrincipal> {
    const benchId = props.benchId ?? (await this.defaultIn(props));
    if (benchId === undefined) {
      throw new TaskNoBenchError();
    }
    return this.require({ ...props, benchId });
  }

  private async defaultIn(props: TaskRequester): Promise<string | undefined> {
    const settings = await this.settings.get(props.ownerUserId);
    const owned = await this.list(props);
    return owned.find((bench) => bench.id === settings?.defaultBenchId)?.id;
  }
}
