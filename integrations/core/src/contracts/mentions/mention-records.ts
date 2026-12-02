import { z } from 'zod';

import { externalRecordSchema } from '#src/contracts/external-record.ts';

export const mentionKindSchema = z
  .enum(['description', 'comment', 'review', 'review-request'])
  .describe(
    '`description` is the body of an issue or pull request. `review-request` is the provider telling someone their review was asked for, which names them without anyone writing to them.',
  );

export const mentionAuthorSchema = z.object({
  handle: z
    .string()
    .min(1)
    .describe(
      'What the provider mentions the author by: a GitHub login or an Atlassian account id. Compared without regard to case.',
    ),
  name: z.string().min(1).describe('How the provider shows the author.'),
  accountType: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'The provider’s own label for the kind of account that wrote it, such as GitHub’s `Bot` or Jira’s `app`. Null when the provider gives none.',
    ),
});

export const mentionedHandleSchema = z.object({
  handle: z
    .string()
    .min(1)
    .describe('The login or account id that was mentioned.'),
  quoted: z
    .boolean()
    .describe(
      'True when this occurrence sits inside text quoted from an earlier message, which notifies nobody.',
    ),
});

/**
 * Text someone wrote that names a person, as a provider shows it. `mentions` lists every
 * handle the text names, so a mention can be matched to the person it concerns later.
 */
export const mentionSchema = externalRecordSchema.extend({
  externalId: z
    .string()
    .min(1)
    .describe(
      'The provider’s id for the comment, review or body that holds the mention. The same text read from a webhook and from a search carries the same id.',
    ),
  kind: mentionKindSchema,
  author: mentionAuthorSchema,
  text: z
    .string()
    .describe(
      'The text as written, with each line quoted from an earlier message starting with `>`.',
    ),
  mentions: z.array(mentionedHandleSchema),
  subject: z
    .string()
    .min(1)
    .describe(
      'The issue, pull request or ticket it was written on, such as `acme-widgets/storefront#12 Fix the cart`.',
    ),
  createdAt: z.iso.datetime({ offset: true }),
});

export type MentionKind = z.infer<typeof mentionKindSchema>;
export type MentionAuthor = z.infer<typeof mentionAuthorSchema>;
export type MentionedHandle = z.infer<typeof mentionedHandleSchema>;
export type Mention = z.infer<typeof mentionSchema>;
