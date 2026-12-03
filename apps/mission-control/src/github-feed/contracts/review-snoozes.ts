import { z } from 'zod';

export const reviewSnoozeParamsSchema = z.object({
  pullRequestId: z.string().min(1).max(100),
});

export const reviewSnoozeBodySchema = z.object({
  headSha: z
    .string()
    .regex(/^[0-9a-f]{40}([0-9a-f]{24})?$/)
    .describe(
      'The head commit the person was looking at, so a push ends the snooze.',
    ),
  until: z.iso
    .datetime({ offset: true })
    .describe('When the snooze ends. Must be in the future.'),
});

/** What a snooze or unsnooze left on the pull request. */
export const reviewSnoozeResultSchema = z.object({
  pullRequestId: z.string(),
  snoozedUntil: z.iso
    .datetime()
    .nullable()
    .describe('Null once the request is no longer snoozed.'),
});

export type ReviewSnoozeResult = z.infer<typeof reviewSnoozeResultSchema>;
