import { z } from 'zod';
import {
  type TaskBenchLimitsEntry,
  taskBenchLimitRanges,
  taskBenchLimitsSchema,
} from '#lib/api/tasks/task-contracts.ts';

/** The form fields that hold a limit in minutes: the limits a bench has, named once in `taskBenchLimitsSchema`. */
export const taskLimitFields = taskBenchLimitsSchema.keyof().options;

export type TaskLimitField = (typeof taskLimitFields)[number];

/** The hidden field that carries the value the page loaded for a limit, so Save can tell which benches were edited. */
export const loadedLimitFieldNames = {
  taskTimeLimitMinutes: 'loaded:taskTimeLimitMinutes',
  chatSilenceLimitMinutes: 'loaded:chatSilenceLimitMinutes',
  chatIdleTimeoutMinutes: 'loaded:chatIdleTimeoutMinutes',
} as const satisfies { [K in TaskLimitField]: `loaded:${K}` };

const wholeMinutes = z
  .string()
  .regex(/^\d+$/)
  .transform((value) => Number(value));

const limitColumns = z.record(z.enum(taskLimitFields), z.array(wholeMinutes));

/**
 * Settings → Tasks as posted: the default bench picked (a bench id, or nothing for “None”), and for each bench its id, its three
 * limits in minutes and the three the page loaded, each field listed once per bench in the same order. Becomes the default bench
 * and one limits entry for each bench whose limits were edited; the others stay as Mission Control stores them.
 */
export const taskSettingsFormSchema = z
  .object({
    defaultBenchId: z.preprocess(
      (value) => (value === '' ? null : value),
      z.uuid().nullable(),
    ),
    benchId: z.array(z.uuid()),
    limits: limitColumns,
    loaded: limitColumns,
  })
  .superRefine((form, ctx) => {
    for (const field of taskLimitFields) {
      const { min, max } = taskBenchLimitRanges[field];
      form.limits[field].forEach((minutes, index) => {
        if (minutes < min || minutes > max) {
          ctx.addIssue({
            code: 'custom',
            message: `${field} takes ${min} to ${max} minutes.`,
            path: ['limits', field, index],
          });
        }
      });

      for (const column of ['limits', 'loaded'] as const) {
        if (form[column][field].length !== form.benchId.length) {
          ctx.addIssue({
            code: 'custom',
            message: 'Each bench needs all three limits.',
            path: ['benchId'],
          });
        }
      }
    }
  })
  .transform((form, ctx) => {
    const benches: TaskBenchLimitsEntry[] = [];
    for (const [index, benchId] of form.benchId.entries()) {
      const taskTimeLimitMinutes = form.limits.taskTimeLimitMinutes[index];
      const chatSilenceLimitMinutes =
        form.limits.chatSilenceLimitMinutes[index];
      const chatIdleTimeoutMinutes = form.limits.chatIdleTimeoutMinutes[index];
      const loadedTaskTime = form.loaded.taskTimeLimitMinutes[index];
      const loadedChatSilence = form.loaded.chatSilenceLimitMinutes[index];
      const loadedChatIdle = form.loaded.chatIdleTimeoutMinutes[index];

      if (
        taskTimeLimitMinutes === undefined ||
        chatSilenceLimitMinutes === undefined ||
        chatIdleTimeoutMinutes === undefined ||
        loadedTaskTime === undefined ||
        loadedChatSilence === undefined ||
        loadedChatIdle === undefined
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'Each bench needs all three limits.',
          path: ['benchId', index],
        });
        return z.NEVER;
      }

      const changed =
        taskTimeLimitMinutes !== loadedTaskTime ||
        chatSilenceLimitMinutes !== loadedChatSilence ||
        chatIdleTimeoutMinutes !== loadedChatIdle;
      if (changed) {
        benches.push({
          benchId,
          taskTimeLimitMinutes,
          chatSilenceLimitMinutes,
          chatIdleTimeoutMinutes,
        });
      }
    }
    return { defaultBenchId: form.defaultBenchId, benches };
  });

/** What Settings → Tasks tells the person when a limit is out of range. */
export const taskLimitsRangeMessage = `Task and silence limits take ${taskBenchLimitRanges.taskTimeLimitMinutes.min} to ${taskBenchLimitRanges.taskTimeLimitMinutes.max} minutes, and the idle timeout ${taskBenchLimitRanges.chatIdleTimeoutMinutes.min} to ${taskBenchLimitRanges.chatIdleTimeoutMinutes.max}.`;
