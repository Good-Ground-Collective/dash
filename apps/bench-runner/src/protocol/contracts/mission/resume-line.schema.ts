import { z } from 'zod';

export const resumeLineSchema = z.object({
  type: z.literal('resume'),
});

export type ResumeLine = z.infer<typeof resumeLineSchema>;
