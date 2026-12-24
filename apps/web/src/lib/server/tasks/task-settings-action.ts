import { type ActionFailure, fail, type RequestEvent } from '@sveltejs/kit';
import type { z } from 'zod';
import { HttpTasks } from '#lib/api/tasks/http-tasks.ts';
import {
  type TaskActionsProps,
  taskActionsPropsSchema,
} from '#lib/server/tasks/task-action-props.ts';
import { TaskRefusals } from '#lib/server/tasks/task-refusals.ts';
import { TaskSlotRefusals } from '#lib/server/tasks/task-slot-refusals.ts';
import {
  taskLimitFields,
  loadedLimitFieldNames,
  loadedSlotsFieldName,
  taskLimitsRangeMessage,
  taskSettingsFormSchema,
} from '#lib/tasks/task-settings-forms.ts';

export type TaskSettingsActionEvent = Pick<RequestEvent, 'fetch' | 'request'>;

/**
 * What Settings → Tasks shows after Save: the bench it was saved as (or tried with), why the save
 * was refused as a whole, or `null`, and the refusal of each bench's slots, by bench id. It went
 * through when there is neither.
 */
export interface TaskSettingsResult {
  taskSettings: {
    defaultBenchId: string | null;
    message: string | null;
    slotRefusals?: Record<string, string>;
  };
}

type Reply = TaskSettingsResult | ActionFailure<TaskSettingsResult>;

/**
 * Settings → Tasks’ `?/save` form action: sets or clears the default bench and saves the limits and
 * slots of each bench that was edited, through Mission Control, from the web server. Benches left
 * unchanged are not sent, so they stay as Mission Control stores them (or defaults them).
 */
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
          posted.getAll(loadedLimitFieldNames[field]),
        ]),
      ),
      maxSlots: posted.getAll('maxSlots'),
      loadedMaxSlots: posted.getAll(loadedSlotsFieldName),
    });

    if (!form.success) {
      return this.refuseUnparsedPost({
        issues: form.error.issues,
        benchIds: posted.getAll('benchId'),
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
      return this.refuseMissionControlError({ error, form: form.data });
    }
  };

  /** Refuses a post there is nothing to send for, leaving everything as stored. */
  private refuseUnparsedPost(props: {
    issues: z.core.$ZodIssue[];
    benchIds: FormDataEntryValue[];
  }): ActionFailure<TaskSettingsResult> {
    if (props.issues.some((issue) => issue.path[0] === 'limits')) {
      return fail(400, {
        taskSettings: {
          defaultBenchId: null,
          message: taskLimitsRangeMessage,
        },
      });
    }

    const slotRefusals = TaskSlotRefusals.unreadable(props);
    if (Object.keys(slotRefusals).length > 0) {
      return fail(400, {
        taskSettings: { defaultBenchId: null, message: null, slotRefusals },
      });
    }

    return fail(400, {
      taskSettings: {
        defaultBenchId: null,
        message: 'That isn’t a bench Dash can save.',
      },
    });
  }

  private refuseMissionControlError(props: {
    error: unknown;
    form: z.output<typeof taskSettingsFormSchema>;
  }): ActionFailure<TaskSettingsResult> {
    const { error } = props;
    const { defaultBenchId, benches } = props.form;
    const slotRefusals = TaskSlotRefusals.of({ error, sent: benches });
    if (Object.keys(slotRefusals).length > 0) {
      return fail(400, {
        taskSettings: { defaultBenchId, message: null, slotRefusals },
      });
    }

    const { status, message } = TaskRefusals.of({
      error,
      didNot: 'save the task settings',
    });
    return fail(status, { taskSettings: { defaultBenchId, message } });
  }
}
