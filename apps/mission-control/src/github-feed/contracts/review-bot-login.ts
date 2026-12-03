import { z } from 'zod';

const githubLoginPattern = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/u;

/**
 * A GitHub login as the review bot comparison sees it: trimmed, lowercase, without the `[bot]`
 * suffix. GraphQL reports an App's login bare and REST with the suffix, so both read the same.
 */
export const normalizedLoginSchema = z.string().transform((login) =>
  login
    .trim()
    .toLowerCase()
    .replace(/\[bot\]$/u, ''),
);

/** A login a person typed as a review bot, normalised. Anything GitHub could not have as a login is refused. */
export const reviewBotLoginSchema = normalizedLoginSchema.pipe(
  z
    .string()
    .regex(
      githubLoginPattern,
      'must be a GitHub login of up to 39 letters, digits and single hyphens, with an optional [bot] suffix',
    ),
);

/** The most review bots one connection can list. */
export const maxReviewBotsPerConnection = 20;

/** The logins a connection's review bots go by, each normalised, in the order given and without repeats. */
export const reviewBotLoginsSchema = z
  .array(reviewBotLoginSchema)
  .max(maxReviewBotsPerConnection)
  .transform((logins) => [...new Set(logins)]);

export const reviewBotListSchema = z.object({
  logins: reviewBotLoginsSchema.describe(
    'The GitHub logins whose reviews count as the connection’s bot verdicts. Empty means no bot verdicts.',
  ),
});

export const reviewBotConnectionParamsSchema = z.object({
  connectionId: z.uuid(),
});

/** What `GET` and `PUT` answer: the logins as saved, or the seed default while none are saved. */
export const reviewBotListResultSchema = z.object({
  logins: z.array(z.string()),
  saved: z
    .boolean()
    .describe(
      'False while the connection has no list of its own and shows the seed default.',
    ),
});

export type ReviewBotListResult = z.infer<typeof reviewBotListResultSchema>;
