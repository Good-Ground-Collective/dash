import { z } from 'zod';

import { rateLimitStatusSchema } from '#src/protocol/contracts/rate-limit-line.schema.ts';

/** 9999-12-31T23:59:59Z, the latest instant a rate-limit line accepts as `resetsAt`. */
const latestEpochSeconds = 253_402_300_799;

/**
 * The SDK's `rate_limit_info` as a rate-limit reading. A status that a rate-limit line cannot carry
 * makes the whole reading unusable; an unreadable `utilization`, `resetsAt` or `rateLimitType` only
 * leaves that field out.
 */
export const rateLimitReadingSchema = z.object({
  status: rateLimitStatusSchema,
  utilization: z.number().nonnegative().optional().catch(undefined),
  resetsAt: z
    .number()
    .nonnegative()
    .max(latestEpochSeconds)
    .transform((seconds) => new Date(seconds * 1000).toISOString())
    .optional()
    .catch(undefined)
    .describe('When the limit resets, in epoch seconds as the SDK sends it'),
  rateLimitType: z.string().max(64).optional().catch(undefined),
});
