import { z } from 'zod';

/** Sent to the person when a run of picking the lines of a pull request has ended, so their open pull request view shows the result without polling. */
export const reviewPicksReadyEventType = 'review-picks.ready';

export const reviewPicksOutcomeSchema = z
  .enum(['picked', 'empty', 'failed', 'budget_reached', 'not_configured'])
  .describe(
    'How the run ended. `failed` covers a model call that failed and a diff that could not be read, and leaves the earlier picks as they were when no failed set was stored.',
  );

export const reviewPicksReadyEventSchema = z.object({
  pullRequestNodeId: z.string().min(1),
  outcome: reviewPicksOutcomeSchema,
});

export type ReviewPicksOutcome = z.infer<typeof reviewPicksOutcomeSchema>;
export type ReviewPicksReadyEvent = z.infer<typeof reviewPicksReadyEventSchema>;
