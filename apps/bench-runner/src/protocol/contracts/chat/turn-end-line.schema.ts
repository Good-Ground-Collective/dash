import { z } from 'zod';

export const turnEndLineSchema = z.object({
  type: z.literal('turn.end'),
  outcome: z
    .enum(['completed', 'interrupted', 'failed'])
    .describe('How the turn ended; the session stays open in every case'),
  sessionId: z.string().describe('Claude Code session id'),
  errors: z.array(z.string()).describe('Why a failed turn failed'),
  costUsd: z.number().optional().describe('Spend reported by the SDK'),
  numTurns: z.number().int().optional().describe('Turns the agent took'),
  durationMs: z.number().int().nonnegative().describe('Turn time in ms'),
});

export type TurnEndLine = z.infer<typeof turnEndLineSchema>;
