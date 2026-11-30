import { z } from 'zod';

/** What GitHub's `rateLimit` field says about the installation's hourly GraphQL budget after a query. */
export const githubRateLimitSchema = z.object({
  cost: z.int().nonnegative().describe('Points this query spent.'),
  remaining: z.int().nonnegative().describe('Points left in the hour.'),
  resetAt: z.iso
    .datetime({ offset: true })
    .describe('When the budget is full again.'),
});

/** The `rateLimit` selection every query sends, matching `githubRateLimitSchema`. */
export const githubRateLimitFields = 'rateLimit { cost remaining resetAt }';

export type GithubRateLimit = z.infer<typeof githubRateLimitSchema>;

/** The `rateLimit` every query of the activity feed selects, beside whatever else it reads. */
export const githubRateLimitDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
});
