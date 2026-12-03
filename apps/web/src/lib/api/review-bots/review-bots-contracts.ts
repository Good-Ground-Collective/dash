import { z } from 'zod';

/** `GET` and `PUT /integrations/github/connections/:connectionId/review-bots` on Mission Control. */
export const reviewBotListSchema = z.object({
  logins: z
    .array(z.string())
    .describe(
      'The GitHub logins whose reviews count as the connection’s bot verdicts, as Mission Control normalised them. Empty means no bot verdicts.',
    ),
  saved: z
    .boolean()
    .describe(
      'False while the connection has no list of its own and shows the default.',
    ),
});

export type ReviewBotList = z.infer<typeof reviewBotListSchema>;
