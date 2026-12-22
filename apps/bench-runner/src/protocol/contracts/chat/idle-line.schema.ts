import { z } from 'zod';

export const idleLineSchema = z.object({
  type: z.literal('idle'),
  sessionId: z
    .string()
    .optional()
    .describe('Claude Code session id to resume from'),
  costUsd: z
    .number()
    .optional()
    .describe(
      'Session-cumulative spend from the last result of this runner life, not summed; the daemon takes the latest life',
    ),
  numTurns: z
    .number()
    .int()
    .optional()
    .describe(
      'Turns summed over every result of this runner life; the daemon sums across lives',
    ),
});

export type IdleLine = z.infer<typeof idleLineSchema>;
