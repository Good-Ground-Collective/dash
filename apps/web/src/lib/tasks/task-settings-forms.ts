import { z } from 'zod';
import {
  type TaskBenchLimitsEntry,
  taskBenchLimitRanges,
  taskBenchLimitsEntrySchema,
  taskBenchLimitsSchema,
} from '#lib/api/tasks/task-contracts.ts';

/** The form fields that hold a limit in minutes: the limits a bench has, named once in `taskBenchLimitsSchema`. */
export const taskLimitFields = taskBenchLimitsSchema.keyof().options;

export type TaskLimitField = (typeof taskLimitFields)[number];

/** The hidden field that carries the value the page loaded for a limit, so Save can tell which benches were edited. */
export class TaskSettingsForms {
  static loadedFieldName(field: TaskLimitField): string {
    return `loaded:${field}`;
  }
}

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
      const columns = taskLimitFields.map((field) => ({
        field,
        minutes: form.limits[field][index],
        loaded: form.loaded[field][index],
      }));
      if (
        columns.some(
          (one) => one.minutes === undefined || one.loaded === undefined,
        )
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'Each bench needs all three limits.',
          path: ['benchId', index],
        });
        return z.NEVER;
      }
      const edited = {
        benchId,
        ...Object.fromEntries(columns.map((one) => [one.field, one.minutes])),
      };
      const changed = columns.some((one) => one.minutes !== one.loaded);
      if (changed) benches.push(taskBenchLimitsEntrySchema.parse(edited));
    }
    return { defaultBenchId: form.defaultBenchId, benches };
  });

/** What Settings → Tasks tells the person when a limit is out of range. */
export const taskLimitsRangeMessage = `Task and silence limits take ${taskBenchLimitRanges.taskTimeLimitMinutes.min} to ${taskBenchLimitRanges.taskTimeLimitMinutes.max} minutes, and the idle timeout ${taskBenchLimitRanges.chatIdleTimeoutMinutes.min} to ${taskBenchLimitRanges.chatIdleTimeoutMinutes.max}.`;
