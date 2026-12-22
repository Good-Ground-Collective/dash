import { z } from 'zod';

export const textLineSchema = z.object({
  type: z.literal('text'),
  text: z
    .string()
    .describe('One finished assistant text block, at most 64 KiB'),
});

export type TextLine = z.infer<typeof textLineSchema>;
