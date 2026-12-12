import { objectiveEngineerSchema } from '@dash/integrations-core';
import { z } from 'zod';

export const objectiveDetailParamsSchema = z.object({
  id: z.string().min(1).max(200),
});

/** `GET /objectives/:id/detail`: the description and Engineer of one initiative or epic, kept off `GET /objectives` so listing objectives never carries them. */
export const objectiveDetailSchema = z.object({
  description: z
    .string()
    .max(20000)
    .nullable()
    .describe('Markdown, or null when the tracker has none.'),
  engineer: objectiveEngineerSchema
    .nullable()
    .describe('Null when the tracker names no Engineer.'),
});

export type ObjectiveDetailReport = z.infer<typeof objectiveDetailSchema>;
