import { z } from 'zod';

export const idleLineSchema = z.object({
  type: z.literal('idle'),
  sessionId: z
    .string()
    .optional()
    .describe('Claude Code session id to resume from'),
});

export type IdleLine = z.infer<typeof idleLineSchema>;
