import { z } from 'zod';

export const idleLineSchema = z.object({
  type: z.literal('idle'),
  sessionId: z
    .string()
    .optional()
    .describe('Claude Code session id to resume from'),
  costUsd: z.number().optional().describe('Spend reported by the SDK'),
  numTurns: z.number().int().optional().describe('Turns the agent took'),
});

export type IdleLine = z.infer<typeof idleLineSchema>;
