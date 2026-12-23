import type { TaskUpdate } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { rateLimitStatuses } from '#src/agent-profiles/contracts/claude-tokens.ts';

/** A rate-limit reading as a run reports it in `task.update`. */
export type ReportedRateLimit = NonNullable<TaskUpdate['payload']['rateLimit']>;

const resetsAtSchema = z.coerce.date().optional();

const observedAtSchema = z.coerce
  .date()
  .transform((seen) => new Date(Math.min(seen.getTime(), Date.now())))
  .describe(
    'When the run saw the reading, never later than it arrives, so a bench with a fast clock cannot hold back later readings.',
  );

const fiveHourReadingSchema = z
  .object({
    status: z.enum(rateLimitStatuses),
    rateLimitType: z.literal('five_hour'),
    utilization: z
      .number()
      .nonnegative()
      .transform((used) => Math.min(used, 1))
      .optional()
      .describe('Claude reports more than the whole limit; that is all of it.'),
    resetsAt: resetsAtSchema,
    observedAt: observedAtSchema,
  })
  .transform((reading) => ({
    rateLimitStatus: reading.status,
    fiveHourUtilization: reading.utilization ?? null,
    fiveHourResetsAt: reading.resetsAt ?? null,
    observedAt: reading.observedAt,
  }));

const otherLimitRejectionSchema = z
  .object({
    status: z.literal('rejected'),
    resetsAt: resetsAtSchema,
    observedAt: observedAtSchema,
  })
  .transform((rejection) => ({
    rateLimitStatus: rejection.status,
    fiveHourResetsAt: rejection.resetsAt ?? null,
    observedAt: rejection.observedAt,
  }));

/**
 * A reported reading as a token stores it. A five-hour reading is kept whole. A rejection by any other limit, or an unnamed one, leaves the token with nothing until that limit resets, so its status and reset are kept and the five-hour utilization stays as it was. It fails to parse for a reading no token keeps: one with a status Dash does not know, or one that is not a rejection and does not say it measures the five-hour window.
 */
export const keptReadingSchema = z.union([
  fiveHourReadingSchema,
  otherLimitRejectionSchema,
]);

export type KeptReading = z.output<typeof keptReadingSchema>;
