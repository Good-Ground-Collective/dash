import { z } from 'zod';

const timestampSchema = z.iso.datetime({ offset: true });

export const filteredMentionSchema = z.object({
  id: z.uuid(),
  provider: z.string().min(1).describe('`github` or `jira`.'),
  author: z.string().min(1).describe('How the provider shows who wrote it.'),
  excerpt: z
    .string()
    .min(1)
    .describe('The start of what was written, without quoted lines.'),
  url: z.url().describe('The comment, review or description on its provider.'),
  subject: z.string().min(1),
  mentionedAt: timestampSchema,
  shown: z
    .boolean()
    .describe(
      'Whether Needs you holds it now: the person’s choice when they made one, else what the classifier’s verdict says.',
    ),
  override: z
    .enum(['show', 'hide'])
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
    urgency: z
      .int()
      .min(1)
      .max(5)
      .nullable()
      .describe('How soon it needs them, 1 to 5.'),
    model: z.string().nullable(),
    decidedAt: timestampSchema.describe('When the verdict was reached.'),
  }),
});

/** `GET /mentions/filtered`: what the classifier judged, newest first. */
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

/** `PUT /mentions/:id/override`. */
export const mentionOverrideSchema = z.object({
  decision: z
    .enum(['show', 'hide'])
    .describe(
      '`show` puts a hidden mention in Needs you anyway; `hide` takes a shown one out. It holds until the person changes it, however the mention is edited.',
    ),
});

/** `POST /mentions/dismiss`: the Dismiss on a Needs you mention. */
export const mentionDismissalSchema = z.object({
  provider: z.enum(['github', 'jira']),
  externalId: z
    .string()
    .min(1)
    .describe(
      'The provider’s id for the mention, as the Needs you item carries it. The mention is hidden for the person who is signed in, and stays hidden however it is edited.',
    ),
});

export type FilteredMention = z.infer<typeof filteredMentionSchema>;
export type FilteredMentions = z.infer<typeof filteredMentionsSchema>;
export type MentionOverride = z.infer<typeof mentionOverrideSchema>;
