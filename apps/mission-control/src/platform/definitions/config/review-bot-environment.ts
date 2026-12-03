import { z } from 'zod';

/** The variables of the environment schema that name the review bot whose verdicts the GitHub feed shows. */
export const reviewBotVariableSchemas = {
  GITHUB_REVIEW_BOT_LOGIN: z
    .string()
    .min(1)
    .default('ggc-flight-rules-review')
    .transform((login) => ReviewBotEnvironment.normalizeLogin(login))
    .pipe(z.string().min(1, 'must not be empty or only a [bot] suffix'))
    .describe(
      'The GitHub login of the review bot. GraphQL reports it bare and REST with a `[bot]` suffix, so it is compared lowercased without the suffix.',
    ),
};

export class ReviewBotEnvironment {
  /** A login as the review bot comparison sees it: lowercase, without the `[bot]` suffix. */
  static normalizeLogin(login: string): string {
    return login
      .trim()
      .toLowerCase()
      .replace(/\[bot\]$/u, '');
  }
}
