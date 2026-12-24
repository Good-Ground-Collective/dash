import { z } from 'zod';
import {
  type TaskBenchSettingsChange,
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

/** The hidden field that carries the slots the page loaded, empty for the default. */
export const loadedSlotsFieldName = 'loaded:maxSlots';

/**
 * Posted as a bench's slots when the field holds text that is not a number. A number field
 * gives that text up as empty, which would otherwise read as the default.
 */
export const unreadableSlots = 'unreadable';

/** A posted slot count, `null` when empty. Its range is left to Mission Control to refuse. */
const postedSlots = z.union([
  z.literal('').transform(() => null),
  z.coerce.number(),
]);

const wholeMinutes = z
  .string()
  .regex(/^\d+$/)
  .transform((value) => Number(value));

const limitColumns = z.record(z.enum(taskLimitFields), z.array(wholeMinutes));

/**
 * Settings → Tasks as posted: the default bench picked (a bench id, or nothing for “None”), and for
 * each bench its id, its three limits in minutes, its slots, and what the page loaded for each,
 * every field listed once per bench in the same order. Becomes the default bench and one entry for
 * each bench that was edited; the others stay as Mission Control stores them. An entry names
 * `maxSlots` only when the slots were edited.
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
    maxSlots: z.array(postedSlots),
    loadedMaxSlots: z.array(postedSlots),
  })
  .superRefine((form, ctx) => {
    for (const column of ['maxSlots', 'loadedMaxSlots'] as const) {
      if (form[column].length !== form.benchId.length) {
        ctx.addIssue({
          code: 'custom',
          message: 'Each bench needs its slots.',
          path: ['benchId'],
        });
      }
    }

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
    const benches: TaskBenchSettingsChange[] = [];
    for (const [index, benchId] of form.benchId.entries()) {
      const taskTimeLimitMinutes = form.limits.taskTimeLimitMinutes[index];
      const chatSilenceLimitMinutes =
        form.limits.chatSilenceLimitMinutes[index];
      const chatIdleTimeoutMinutes = form.limits.chatIdleTimeoutMinutes[index];
      const loadedTaskTime = form.loaded.taskTimeLimitMinutes[index];
      const loadedChatSilence = form.loaded.chatSilenceLimitMinutes[index];
      const loadedChatIdle = form.loaded.chatIdleTimeoutMinutes[index];
      const maxSlots = form.maxSlots[index];
      const slotsChanged = maxSlots !== form.loadedMaxSlots[index];

      if (
        taskTimeLimitMinutes === undefined ||
        chatSilenceLimitMinutes === undefined ||
        chatIdleTimeoutMinutes === undefined ||
        loadedTaskTime === undefined ||
        loadedChatSilence === undefined ||
        loadedChatIdle === undefined ||
        maxSlots === undefined
      ) {
        ctx.addIssue({
          code: 'custom',
          message: 'Each bench needs all three limits.',
          path: ['benchId', index],
        });
        return z.NEVER;
      }

      const changed =
        slotsChanged ||
        taskTimeLimitMinutes !== loadedTaskTime ||
        chatSilenceLimitMinutes !== loadedChatSilence ||
        chatIdleTimeoutMinutes !== loadedChatIdle;
      if (changed) {
        benches.push({
          benchId,
          taskTimeLimitMinutes,
          chatSilenceLimitMinutes,
          chatIdleTimeoutMinutes,
          ...(slotsChanged && { maxSlots }),
        });
      }
    }
    return { defaultBenchId: form.defaultBenchId, benches };
  });

/** What Settings → Tasks tells the person when a limit is out of range. */
export const taskLimitsRangeMessage = `Task and silence limits take ${taskBenchLimitRanges.taskTimeLimitMinutes.min} to ${taskBenchLimitRanges.taskTimeLimitMinutes.max} minutes, and the idle timeout ${taskBenchLimitRanges.chatIdleTimeoutMinutes.min} to ${taskBenchLimitRanges.chatIdleTimeoutMinutes.max}.`;
