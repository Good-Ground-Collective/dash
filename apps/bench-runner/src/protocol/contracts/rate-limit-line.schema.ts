import { z } from 'zod';

export const rateLimitStatusSchema = z.enum([
  'allowed',
  'allowed_warning',
  'rejected',
]);

export const rateLimitLineSchema = z.object({
  type: z.literal('rate_limit'),
  status: rateLimitStatusSchema.describe(
    'Whether the Claude token of the run still has headroom',
  ),
  utilization: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('Share of the limit already used'),
  resetsAt: z.iso.datetime().optional().describe('When the limit resets'),
  observedAt: z.iso.datetime().describe('When the runner saw the reading'),
});

export type RateLimitLine = z.infer<typeof rateLimitLineSchema>;
