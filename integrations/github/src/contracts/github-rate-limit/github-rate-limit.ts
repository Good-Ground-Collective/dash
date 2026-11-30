import { z } from 'zod';

/** What GitHub's `rateLimit` field says about the hourly GraphQL budget of the token in use, an installation's or a person's, after a query. */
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

/** The `rateLimit` every metered query selects, beside whatever else it reads. */
export const githubRateLimitDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
});
