import { z } from 'zod';

export const pauseLineSchema = z.object({
  type: z.literal('pause'),
});

export type PauseLine = z.infer<typeof pauseLineSchema>;
