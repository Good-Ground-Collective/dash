import { z } from 'zod';
import { taskBenchLimitRanges } from '#lib/api/tasks/task-contracts.ts';

const {
  taskTimeLimitMinutes,
  chatSilenceLimitMinutes,
  chatIdleTimeoutMinutes,
} = taskBenchLimitRanges;

const minutesSchema = (range: { min: number; max: number }) =>
  z.coerce.number().int().min(range.min).max(range.max);

/**
 * Settings → Tasks as posted: the default bench picked (a bench id, or nothing for “None”), and for each bench its id and its three
 * limits in minutes, each field listed once per bench in the same order. Becomes the default bench and one limits entry per bench.
 */
export const taskSettingsFormSchema = z
  .object({
    defaultBenchId: z.preprocess(
      (value) => (value === '' ? null : value),
      z.uuid().nullable(),
    ),
    benchId: z.array(z.uuid()),
    taskTimeLimitMinutes: z.array(minutesSchema(taskTimeLimitMinutes)),
    chatSilenceLimitMinutes: z.array(minutesSchema(chatSilenceLimitMinutes)),
    chatIdleTimeoutMinutes: z.array(minutesSchema(chatIdleTimeoutMinutes)),
  })
  .refine(
    (form) =>
      [
        form.taskTimeLimitMinutes,
        form.chatSilenceLimitMinutes,
        form.chatIdleTimeoutMinutes,
      ].every((column) => column.length === form.benchId.length),
    { message: 'Each bench needs all three limits.', path: ['benchId'] },
  )
  .transform((form) => ({
    defaultBenchId: form.defaultBenchId,
    benches: form.benchId.map((benchId, index) => ({
      benchId,
      taskTimeLimitMinutes: form.taskTimeLimitMinutes[index] ?? 0,
      chatSilenceLimitMinutes: form.chatSilenceLimitMinutes[index] ?? 0,
      chatIdleTimeoutMinutes: form.chatIdleTimeoutMinutes[index] ?? 0,
    })),
  }));

/** What Settings → Tasks tells the person when a limit is out of range. */
export const taskLimitsRangeMessage = `Task and silence limits take ${taskTimeLimitMinutes.min} to ${taskTimeLimitMinutes.max} minutes, and the idle timeout ${chatIdleTimeoutMinutes.min} to ${chatIdleTimeoutMinutes.max}.`;

/** The form fields that hold a limit in minutes. */
export const taskLimitFields = [
  'taskTimeLimitMinutes',
  'chatSilenceLimitMinutes',
  'chatIdleTimeoutMinutes',
] as const;
