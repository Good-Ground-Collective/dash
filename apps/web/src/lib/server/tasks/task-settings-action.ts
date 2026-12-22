import { type ActionFailure, fail, type RequestEvent } from '@sveltejs/kit';
import { HttpTasks } from '#lib/api/tasks/http-tasks.ts';
import {
  type TaskActionsProps,
  taskActionsPropsSchema,
} from '#lib/server/tasks/task-action-props.ts';
import { TaskRefusals } from '#lib/server/tasks/task-refusals.ts';
import { taskSettingsFormSchema } from '#lib/tasks/task-settings-forms.ts';

export type TaskSettingsActionEvent = Pick<RequestEvent, 'fetch' | 'request'>;

/** What Settings → Tasks shows after Save: the bench it was saved as (or tried with), and why it was refused, or `null`. */
export interface TaskSettingsResult {
  taskSettings: { defaultBenchId: string | null; message: string | null };
}

type Reply = TaskSettingsResult | ActionFailure<TaskSettingsResult>;

/** Settings → Tasks’ `?/save` form action: sets or clears the default bench through Mission Control, from the web server. */
export interface TaskSettingsAction {
  readonly save: (event: TaskSettingsActionEvent) => Promise<Reply>;
}

export class MissionControlTaskSettingsAction implements TaskSettingsAction {
  private readonly apiBaseUrl: string;

  constructor(props: TaskActionsProps) {
    this.apiBaseUrl = taskActionsPropsSchema.parse(props).apiBaseUrl;
  }

  readonly save = async (event: TaskSettingsActionEvent): Promise<Reply> => {
    const form = taskSettingsFormSchema.safeParse(
      Object.fromEntries(await event.request.formData()),
    );
    if (!form.success) {
      return fail(400, {
        taskSettings: {
          defaultBenchId: null,
          message: 'That isn’t a bench Dash can save.',
        },
      });
    }

    const client = new HttpTasks({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    try {
      const saved = await client.saveDefaultBench({
        benchId: form.data.defaultBenchId,
      });
      return { taskSettings: { defaultBenchId: saved, message: null } };
    } catch (error) {
      const { status, message } = TaskRefusals.of({
        error,
        didNot: 'save the default bench',
      });
      return fail(status, {
        taskSettings: { defaultBenchId: form.data.defaultBenchId, message },
      });
    }
  };
}
