import { z } from 'zod';

import { BenchNotFoundError } from '#src/benches/errors.ts';
import type {
  TaskBenchLimitsEntry,
  TaskSettingsView,
} from '#src/tasks/contracts/task-routes.ts';
import { defaultTaskBenchLimits } from '#src/tasks/definitions/task-limits/default-task-bench-limits.ts';
import type { TaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import type { OwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';

const storedOwnedTaskSettingsPropsSchema = z.object({
  benches: z.custom<OwnedTaskBenches>(),
  settings: z.custom<TaskSettingsRepository>(),
  benchSettings: z.custom<TaskBenchSettingsRepository>(),
});

export interface OwnedTaskSettings {
  /** The default bench and, for each bench the person owns, its task limits in minutes: the defaults for a bench they never chose for. */
  read(props: { ownerUserId: string }): Promise<TaskSettingsView>;
  /** Sets the default bench, or clears it with `null`, and saves the limits of the benches named in `benches`, then answers as `read` does. Rejects with `BenchNotFoundError`, and saves nothing, when any bench named is not the person's, and with `TaskBenchNotPairedForTasksError` for a default bench not paired for tasks. Those checks run before any write; the writes themselves are separate, so a storage failure part way through can leave the default bench and the benches saved before it changed. */
  save(props: {
    ownerUserId: string;
    defaultBenchId: string | null;
    benches?: readonly TaskBenchLimitsEntry[] | undefined;
  }): Promise<TaskSettingsView>;
}

/** What a person chose for their tasks: which bench they go to, and how long each bench lets them run, wait and idle. */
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

  async read(props: { ownerUserId: string }): Promise<TaskSettingsView> {
    const owned = await this.benches.list(props);
    const chosen = await this.benchSettings.list(props.ownerUserId);
    const settings = await this.settings.get(props.ownerUserId);
    return {
      defaultBenchId: settings?.defaultBenchId ?? null,
      benches: owned.map((bench) => ({
        benchId: bench.id,
        ...(chosen.get(bench.id) ?? defaultTaskBenchLimits),
      })),
    };
  }

  async save(props: {
    ownerUserId: string;
    defaultBenchId: string | null;
    benches?: readonly TaskBenchLimitsEntry[] | undefined;
  }): Promise<TaskSettingsView> {
    const { ownerUserId } = props;
    const owned = await this.benches.list({ ownerUserId });
    const named = [
      ...(props.defaultBenchId === null ? [] : [props.defaultBenchId]),
      ...(props.benches ?? []).map((entry) => entry.benchId),
    ];
    for (const benchId of named) {
      if (!owned.some((bench) => bench.id === benchId)) {
        throw new BenchNotFoundError({ benchId });
      }
    }
    if (props.defaultBenchId !== null) {
      await this.benches.require({
        ownerUserId,
        benchId: props.defaultBenchId,
      });
    }

    await this.settings.put(ownerUserId, props.defaultBenchId);
    for (const { benchId, ...limits } of props.benches ?? []) {
      await this.benchSettings.put(ownerUserId, benchId, limits);
    }
    return this.read({ ownerUserId });
  }
}
