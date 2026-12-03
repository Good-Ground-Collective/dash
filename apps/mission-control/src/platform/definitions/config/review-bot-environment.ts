import { z } from 'zod';

import { reviewBotLoginSchema } from '#src/github-feed/contracts/review-bot-login.ts';

/** The variables of the environment schema that seed the review bot of GitHub connections that have no list of their own. */
export const reviewBotVariableSchemas = {
  GITHUB_REVIEW_BOT_LOGIN: z
    .string()
    .min(1)
    .default('ggc-flight-rules-review')
    .pipe(reviewBotLoginSchema)
    .describe(
      'The GitHub login of the review bot a connection uses until someone saves a list of review bots for it, which replaces this login for that connection. GraphQL reports a bot bare and REST with a `[bot]` suffix, so it is compared lowercased without the suffix.',
    ),
};
