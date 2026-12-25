import { z } from 'zod';

import type { ServicePrincipal } from '#src/auth/contracts/principal.ts';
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
   * The default bench and, for each bench the person paired in the workspace, its task limits in
   * minutes and its slots: the defaults for a bench they never chose for. A default bench in
   * another workspace is answered as none.
   */
  read(props: TaskRequester): Promise<TaskSettingsView>;
  /**
   * Sets the default bench, or with `null` clears one that is in the workspace, and saves the settings of the benches named
   * in `benches`, then answers as `read` does. Rejects with `BenchNotFoundError`, and saves
   * nothing, when any bench named is not one `read` answers, and with `TaskBenchNotPairedForTasksError`
   * for a default bench not paired for tasks. There is one default bench per person, so setting one
   * replaces a default bench held in another workspace of the same person. Those checks run before any write; the writes
   * themselves are separate, so a storage failure part way through can leave the default bench and
   * the benches saved before it changed.
   */
  save(
    props: TaskRequester & {
      defaultBenchId: string | null;
      benches?: readonly TaskBenchSettingsChangeEntry[] | undefined;
    },
  ): Promise<TaskSettingsView>;
}

/**
 * What a person chose for their tasks: which bench they go to, how long each bench lets them run,
 * wait and idle, and how many slots it has.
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
    const owned = await this.benches.list(props);
    const chosen = await this.benchSettings.list(props.ownerUserId);
    const settings = await this.settings.get(props.ownerUserId);
    return {
      defaultBenchId:
        owned.find((bench) => bench.id === settings?.defaultBenchId)?.id ??
        null,
      benches: owned.map((bench) => {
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
    const { ownerUserId, workspaceId } = props;
    const owned = await this.benches.list({ ownerUserId, workspaceId });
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
        workspaceId,
        benchId: props.defaultBenchId,
      });
    }

    await this.settings.put(
      ownerUserId,
      props.defaultBenchId ?? (await this.defaultElsewhere(ownerUserId, owned)),
    );
    for (const { benchId, ...chosen } of props.benches ?? []) {
      await this.benchSettings.put(ownerUserId, benchId, chosen);
    }
    return this.read({ ownerUserId, workspaceId });
  }

  /** The default bench to leave alone when this workspace's default is cleared: one outside `owned`, or `null`. */
  private async defaultElsewhere(
    ownerUserId: string,
    owned: readonly ServicePrincipal[],
  ): Promise<string | null> {
    const stored = (await this.settings.get(ownerUserId))?.defaultBenchId;
    return owned.some((bench) => bench.id === stored) ? null : (stored ?? null);
  }
}
