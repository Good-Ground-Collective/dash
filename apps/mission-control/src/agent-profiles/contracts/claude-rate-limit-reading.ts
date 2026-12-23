import type { TaskUpdate } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { rateLimitStatuses } from '#src/agent-profiles/contracts/claude-tokens.ts';

/** A rate-limit reading as a run reports it in `task.update`. */
export type ReportedRateLimit = NonNullable<TaskUpdate['payload']['rateLimit']>;

/**
 * A reported reading as a token stores it. It fails to parse for a reading no token keeps: one with a status Dash does not know, or one that does not say it measures the five-hour window, since an unnamed limit may be any of them.
 */
export const fiveHourReadingSchema = z
  .object({
    status: z.enum(rateLimitStatuses),
    rateLimitType: z.literal('five_hour'),
    utilization: z
      .number()
      .nonnegative()
      .transform((used) => Math.min(used, 1))
      .optional()
      .describe('Claude reports more than the whole limit; that is all of it.'),
    resetsAt: z.coerce.date().optional(),
    observedAt: z.coerce.date(),
  })
  .transform((reading) => ({
    rateLimitStatus: reading.status,
    fiveHourUtilization: reading.utilization ?? null,
    fiveHourResetsAt: reading.resetsAt ?? null,
    observedAt: reading.observedAt,
  }));

export type FiveHourReading = z.output<typeof fiveHourReadingSchema>;
