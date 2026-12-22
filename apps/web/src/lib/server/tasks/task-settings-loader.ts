import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { HttpTasks } from '#lib/api/tasks/http-tasks.ts';
import type { AuthPageLoadEvent } from '#lib/server/auth-page-loader.ts';
import {
  type TaskBenchLimitsEntry,
  taskBenchLimitDefaults,
} from '#lib/api/tasks/task-contracts.ts';
import type { TaskSettingsChoices } from '#lib/tasks/task-bench-choices.ts';

export const taskSettingsLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type TaskSettingsLoaderProps = z.input<
  typeof taskSettingsLoaderPropsSchema
>;

/** Reads the person's benches, default bench and each bench's limits (the defaults for one never chosen for) for Settings → Tasks: `null` when Mission Control didn't send them, so a failed read never fails the page. */
export interface TaskSettingsLoader {
  readonly read: (
    event: AuthPageLoadEvent,
  ) => Promise<TaskSettingsChoices | null>;
}

export class MissionControlTaskSettingsLoader implements TaskSettingsLoader {
  private readonly apiBaseUrl: string;

  constructor(props: TaskSettingsLoaderProps) {
    this.apiBaseUrl = taskSettingsLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly read = async (
    event: AuthPageLoadEvent,
  ): Promise<TaskSettingsChoices | null> => {
    const client = new HttpTasks({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    try {
      const [benches, settings] = await Promise.all([
        client.benches(),
        client.settings(),
      ]);
      const limits: TaskBenchLimitsEntry[] = benches.map(
        (bench) =>
          settings.benches.find((one) => one.benchId === bench.benchId) ?? {
            benchId: bench.benchId,
            ...taskBenchLimitDefaults,
          },
      );
      return { benches, defaultBenchId: settings.defaultBenchId, limits };
    } catch (error) {
      console.warn(
        `Mission Control did not send the task settings: ${String(error)}`,
      );
      return null;
    }
  };
}
