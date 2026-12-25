import { z } from 'zod';

export const stopLineSchema = z.object({
  type: z.literal('stop'),
});

export type StopLine = z.infer<typeof stopLineSchema>;
