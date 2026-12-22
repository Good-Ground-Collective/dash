import { type ActionFailure, fail, type RequestEvent } from '@sveltejs/kit';
import { HttpTasks } from '#lib/api/tasks/http-tasks.ts';
import {
  type TaskActionsProps,
  taskActionsPropsSchema,
} from '#lib/server/tasks/task-action-props.ts';
import { TaskRefusals } from '#lib/server/tasks/task-refusals.ts';
import {
  taskLimitFields,
  TaskSettingsForms,
  taskLimitsRangeMessage,
  taskSettingsFormSchema,
} from '#lib/tasks/task-settings-forms.ts';

export type TaskSettingsActionEvent = Pick<RequestEvent, 'fetch' | 'request'>;

/** What Settings → Tasks shows after Save: the bench it was saved as (or tried with), and why it was refused, or `null`. */
export interface TaskSettingsResult {
  taskSettings: { defaultBenchId: string | null; message: string | null };
}

type Reply = TaskSettingsResult | ActionFailure<TaskSettingsResult>;

/** Settings → Tasks’ `?/save` form action: sets or clears the default bench and saves the limits of each bench whose limits were edited, through Mission Control, from the web server. Benches left unchanged are not sent, so they stay as Mission Control stores them (or defaults them). */
export interface TaskSettingsAction {
  readonly save: (event: TaskSettingsActionEvent) => Promise<Reply>;
}

export class MissionControlTaskSettingsAction implements TaskSettingsAction {
  private readonly apiBaseUrl: string;

  constructor(props: TaskActionsProps) {
    this.apiBaseUrl = taskActionsPropsSchema.parse(props).apiBaseUrl;
  }

  readonly save = async (event: TaskSettingsActionEvent): Promise<Reply> => {
    const posted = await event.request.formData();
    const form = taskSettingsFormSchema.safeParse({
      defaultBenchId: posted.get('defaultBenchId'),
      benchId: posted.getAll('benchId'),
      limits: Object.fromEntries(
        taskLimitFields.map((field) => [field, posted.getAll(field)]),
      ),
      loaded: Object.fromEntries(
        taskLimitFields.map((field) => [
          field,
          posted.getAll(TaskSettingsForms.loadedFieldName(field)),
        ]),
      ),
    });
    if (!form.success) {
      const limitRefused = form.error.issues.some(
        (issue) => issue.path[0] === 'limits',
      );
      return fail(400, {
        taskSettings: {
          defaultBenchId: null,
          message: limitRefused
            ? taskLimitsRangeMessage
            : 'That isn’t a bench Dash can save.',
        },
      });
    }

    const client = new HttpTasks({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    try {
      const saved = await client.saveSettings(form.data);
      return {
        taskSettings: { defaultBenchId: saved.defaultBenchId, message: null },
      };
    } catch (error) {
      const { status, message } = TaskRefusals.of({
        error,
        didNot: 'save the task settings',
      });
      return fail(status, {
        taskSettings: { defaultBenchId: form.data.defaultBenchId, message },
      });
    }
  };
}
