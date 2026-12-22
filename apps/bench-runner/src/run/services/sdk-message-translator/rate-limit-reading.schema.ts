import { z } from 'zod';

import { rateLimitStatusSchema } from '#src/protocol/contracts/rate-limit-line.schema.ts';

/** 9999-12-31T23:59:59Z, the latest instant a rate-limit line accepts as `resetsAt`. */
const latestEpochSeconds = 253_402_300_799;

/**
 * The SDK's `rate_limit_info` as a rate-limit reading. A status Dash does not know makes the whole
 * reading unusable; an unreadable `utilization`, `resetsAt` or `rateLimitType` only leaves that
 * field out. `resetsAt` arrives as epoch seconds.
 */
export const rateLimitReadingSchema = z
  .object({
    status: rateLimitStatusSchema,
    utilization: z
      .number()
      .nonnegative()
      .transform((share) => Math.min(share, 1))
      .optional()
      .catch(undefined),
    resetsAt: z
      .number()
      .nonnegative()
      .max(latestEpochSeconds)
      .transform((seconds) => new Date(seconds * 1000).toISOString())
      .optional()
      .catch(undefined),
    rateLimitType: z.string().max(64).optional().catch(undefined),
  })
  .transform(({ resetsAt, ...reading }) => {
    if (resetsAt === undefined) {
      return reading;
    }
    return { ...reading, resetsAt };
  });
