import { z } from 'zod';

const timestampSchema = z.iso.datetime({ offset: true }).pipe(z.coerce.date());

const overrideSchema = z.enum(['show', 'hide']);

export const filteredMentionSchema = z.object({
  id: z.uuid(),
  provider: z.string().min(1).describe('`github` or `jira`.'),
  author: z
    .string()
    .min(1)
    .describe(
      'How the provider shows who wrote it, so it is untrusted text to show as plain text.',
    ),
  excerpt: z
    .string()
    .min(1)
    .describe(
      'The start of what was written, so it is untrusted text to show as plain text.',
    ),
  url: z
    .url({ protocol: /^https$/u })
    .describe('The comment, review or description on its provider.'),
  subject: z
    .string()
    .min(1)
    .describe(
      'The issue, pull request or ticket it was written on, so it is untrusted text to show as plain text.',
    ),
  mentionedAt: timestampSchema,
  shown: z
    .boolean()
    .describe(
      'Whether Needs you holds it now: the person’s choice when they made one, else what the classifier’s verdict says.',
    ),
  override: overrideSchema
    .nullable()
    .describe('What the person decided. `null` while they have not.'),
  verdict: z.object({
    outcome: z
      .enum(['classified', 'unclassified'])
      .describe(
        '`unclassified` is a mention that was shown without being judged.',
      ),
    fallbackReason: z
      .enum(['not_configured', 'budget_reached', 'failed'])
      .nullable()
      .describe('Why it was not judged. `null` when it was.'),
    actionableProbability: z
      .number()
      .min(0)
      .max(1)
      .nullable()
      .describe(
        'The probability that it asks the person something or needs their decision or action.',
      ),
    urgency: z.int().min(1).max(5).nullable(),
    model: z.string().nullable(),
    decidedAt: timestampSchema,
  }),
});

/** `GET /mentions/filtered` on Mission Control. */
export const filteredMentionsSchema = z.object({
  threshold: z
    .number()
    .min(0)
    .max(1)
    .describe(
      'The probability from which a judged mention is shown without the person’s say.',
    ),
  mentions: z.array(filteredMentionSchema),
});

export const mentionClassificationReportSchema = z.object({
  configured: z
    .boolean()
    .describe('Whether this Dash has an OpenAI key, which judging needs.'),
  budget: z.object({
    month: z
      .string()
      .regex(/^\d{4}-\d{2}$/u)
      .describe('The budget month, YYYY-MM, in the owner’s time zone.'),
    spentUsd: z.number().nonnegative(),
    capUsd: z.number().nonnegative(),
    reached: z.boolean(),
  }),
  stoppedBecause: z
    .enum(['not_configured', 'monthly_budget_used'])
    .nullable()
    .describe(
      'Why mentions are being shown without being judged. `null` while they are judged.',
    ),
});

export type FilteredMention = z.infer<typeof filteredMentionSchema>;
export type FilteredMentions = z.infer<typeof filteredMentionsSchema>;
export type MentionOverrideChoice = z.infer<typeof overrideSchema>;
export type MentionBudget = z.infer<
  typeof mentionClassificationReportSchema
>['budget'];
export type MentionClassificationReport = z.infer<
  typeof mentionClassificationReportSchema
>;
