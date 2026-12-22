import { z } from 'zod';

export const textDeltaLineSchema = z.object({
  type: z.literal('text.delta'),
  text: z.string().describe('Streamed text coalesced over about 150 ms'),
});

export type TextDeltaLine = z.infer<typeof textDeltaLineSchema>;
