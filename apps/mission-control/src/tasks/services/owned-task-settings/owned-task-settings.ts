import { z } from 'zod';

import { PersonalBench } from '#src/benches/definitions/personal-bench/personal-bench.ts';
import { BenchNotFoundError } from '#src/benches/errors.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import type {
  TaskBenchSettingsChangeEntry,
  TaskSettingsView,
} from '#src/tasks/contracts/task-routes.ts';
import { defaultTaskBenchLimits } from '#src/tasks/definitions/task-limits/default-task-bench-limits.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import type { TaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import type { OwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';

const storedOwnedTaskSettingsPropsSchema = z.object({
  benches: z.custom<OwnedTaskBenches>(),
  settings: z.custom<TaskSettingsRepository>(),
  benchSettings: z.custom<TaskBenchSettingsRepository>(),
});

export interface OwnedTaskSettings {
  /**
   * The person's default bench in the workspace and, for each bench of the workspace, its task
   * limits in minutes and its slots: the defaults for a bench nothing was chosen for. A default
   * that is now someone else's Personal bench reads as none.
   */
  read(props: TaskRequester): Promise<TaskSettingsView>;
  /**
   * Sets the person's default bench in the workspace, or with `null` clears it, and saves the
   * settings of the benches named in `benches`, which bind every member's work on them, then
   * answers as `read` does. Rejects with `BenchNotFoundError`, and saves nothing, when any bench
   * named is not one `read` answers, and with `TaskBenchNotPairedForTasksError` for a default bench
   * not paired for tasks, and with `TaskBenchPersonalError` for a default bench that is someone
   * else's Personal one. Those checks run before any write; the writes themselves are separate, so
   * a storage failure part way through can leave the default bench and the benches saved before it
   * changed.
   */
  save(
    props: TaskRequester & {
      defaultBenchId: string | null;
      benches?: readonly TaskBenchSettingsChangeEntry[] | undefined;
    },
  ): Promise<TaskSettingsView>;
}

/**
 * What was chosen for tasks in a workspace: the bench each person's tasks go to, and how long each
 * bench lets any task run, wait and idle, and how many slots it has.
 */
export class StoredOwnedTaskSettings implements OwnedTaskSettings {
  private readonly benches: OwnedTaskBenches;
  private readonly settings: TaskSettingsRepository;
  private readonly benchSettings: TaskBenchSettingsRepository;

  constructor(props: z.input<typeof storedOwnedTaskSettingsPropsSchema>) {
    const parsed = storedOwnedTaskSettingsPropsSchema.parse(props);
    this.benches = parsed.benches;
    this.settings = parsed.settings;
    this.benchSettings = parsed.benchSettings;
  }

  async read(props: TaskRequester): Promise<TaskSettingsView> {
    const benches = await this.benches.list(props);
    const chosen = await this.benchSettings.list(props);
    const settings = await this.settings.get({
      ownerUserId: props.userId,
      workspaceId: props.workspaceId,
    });
    const chosenDefault = benches.find(
      (bench) =>
        bench.id === settings?.defaultBenchId &&
        !PersonalBench.refuses({ bench, workOwnerId: props.userId }),
    );
    return {
      defaultBenchId: chosenDefault?.id ?? null,
      benches: benches.map((bench) => {
        const saved = chosen.get(bench.id);
        return {
          benchId: bench.id,
          ...(saved ?? defaultTaskBenchLimits),
          maxSlots: saved?.maxSlots ?? taskLimits.maxRunningPerBench,
        };
      }),
    };
  }

  async save(
    props: TaskRequester & {
      defaultBenchId: string | null;
      benches?: readonly TaskBenchSettingsChangeEntry[] | undefined;
    },
  ): Promise<TaskSettingsView> {
    const { userId, workspaceId, defaultBenchId } = props;
    const benches = await this.benches.list({ userId, workspaceId });
    const named = [
      ...(defaultBenchId === null ? [] : [defaultBenchId]),
      ...(props.benches ?? []).map((entry) => entry.benchId),
    ];
    for (const benchId of named) {
      if (!benches.some((bench) => bench.id === benchId)) {
        throw new BenchNotFoundError({ benchId });
      }
    }
    if (defaultBenchId !== null) {
      await this.benches.require({
        userId,
        workspaceId,
        workOwnerId: userId,
        benchId: defaultBenchId,
      });
    }

    await this.settings.put({
      ownerUserId: userId,
      workspaceId,
      defaultBenchId,
    });
    for (const { benchId, ...settings } of props.benches ?? []) {
      await this.benchSettings.put({
        updatedBy: userId,
        workspaceId,
        benchId,
        settings,
      });
    }
    return this.read({ userId, workspaceId });
  }
}
