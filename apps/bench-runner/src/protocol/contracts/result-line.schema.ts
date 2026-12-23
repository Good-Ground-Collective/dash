import { z } from 'zod';

export const resultLineSchema = z.object({
  type: z.literal('result'),
  outcome: z
    .enum(['done', 'failed', 'cancelled', 'timed_out'])
    .describe('How the task ended'),
  failureCode: z
    .string()
    .optional()
    .describe(
      'Why a failed run failed, set only with outcome failed. Known values: toolchain_missing (claude older than the minimum), plugin_error (a plugin failed to load and the run failed), artifact_refused (Dash refused the answer document), claude_auth_failed (Claude refused the token of the run), runner_error (anything else)',
    ),
  sessionId: z.string().optional().describe('Claude Code session id'),
  answer: z.string().optional().describe('Final answer, at most 64 KiB'),
  artifactId: z.string().optional().describe('Artifact holding the answer'),
  version: z.number().int().optional().describe('Version of that artifact'),
  errors: z.array(z.string()).describe('Why the task did not finish'),
  costUsd: z.number().optional().describe('Spend reported by the SDK'),
  numTurns: z.number().int().optional().describe('Turns the agent took'),
  durationMs: z.number().int().nonnegative().describe('Run time in ms'),
});

export type ResultLine = z.infer<typeof resultLineSchema>;
