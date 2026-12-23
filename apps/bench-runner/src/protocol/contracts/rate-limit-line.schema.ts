import { z } from 'zod';

/** The rate-limit statuses Claude reports today. The line accepts any other status. */
export const knownRateLimitStatuses = [
  'allowed',
  'allowed_warning',
  'rejected',
] as const;

export const rateLimitStatusSchema = z
  .string()
  .min(1)
  .max(64)
  .meta({ examples: [...knownRateLimitStatuses] });

export const rateLimitLineSchema = z.object({
  type: z.literal('rate_limit'),
  status: rateLimitStatusSchema.describe(
    `Whether the Claude token of the run still has headroom. Known values: ${knownRateLimitStatuses.join(', ')}`,
  ),
  utilization: z
    .number()
    .min(0)
    .optional()
    .describe('Share of the limit already used, as a fraction'),
  resetsAt: z.iso.datetime().optional().describe('When the limit resets'),
  rateLimitType: z
    .string()
    .max(64)
    .optional()
    .describe('Which limit the reading is for'),
  observedAt: z.iso.datetime().describe('When the runner saw the reading'),
});

export type RateLimitLine = z.infer<typeof rateLimitLineSchema>;
