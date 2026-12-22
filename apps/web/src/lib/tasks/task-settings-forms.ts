import { z } from 'zod';

/** The default bench picked on Settings → Tasks: a bench id, or nothing for “None”. */
export const taskSettingsFormSchema = z.object({
  defaultBenchId: z.preprocess(
    (value) => (value === '' ? null : value),
    z.uuid().nullable(),
  ),
});
