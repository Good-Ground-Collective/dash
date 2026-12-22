import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { HttpTasks } from '#lib/api/tasks/http-tasks.ts';
import type { AuthPageLoadEvent } from '#lib/server/auth-page-loader.ts';
import { TaskBenchChoicesReader } from '#lib/server/tasks/task-bench-choices-reader.ts';
import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

export const taskSettingsLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type TaskSettingsLoaderProps = z.input<
  typeof taskSettingsLoaderPropsSchema
>;

/** Reads the person's benches and default bench for Settings → Tasks: `null` when Mission Control didn't send them, so a failed read never fails the page. */
export interface TaskSettingsLoader {
  readonly read: (event: AuthPageLoadEvent) => Promise<TaskBenchChoices | null>;
}

export class MissionControlTaskSettingsLoader implements TaskSettingsLoader {
  private readonly apiBaseUrl: string;

  constructor(props: TaskSettingsLoaderProps) {
    this.apiBaseUrl = taskSettingsLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly read = async (
    event: AuthPageLoadEvent,
  ): Promise<TaskBenchChoices | null> =>
    TaskBenchChoicesReader.read(
      new HttpTasks({ baseUrl: this.apiBaseUrl, fetch: event.fetch }),
    );
}
