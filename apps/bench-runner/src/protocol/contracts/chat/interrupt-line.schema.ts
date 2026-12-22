import { z } from 'zod';

export const interruptLineSchema = z.object({
  type: z.literal('interrupt'),
});

export type InterruptLine = z.infer<typeof interruptLineSchema>;
