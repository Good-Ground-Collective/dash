import { z } from 'zod';

export const turnStartLineSchema = z
  .object({
    type: z.literal('turn.start'),
  })
  .describe(
    'A turn began that no delivered message announces, so the session is no longer idle',
  );

export type TurnStartLine = z.infer<typeof turnStartLineSchema>;
