import { z } from 'zod';

import { guestActivityQuerySchema } from '#src/contracts/guest-activity-feed/guest-activity-feed-records.ts';
import { mentionSchema } from '#src/contracts/mentions/mention-records.ts';

export const guestMentionQuerySchema = guestActivityQuerySchema.extend({
  since: z.iso
    .datetime({ offset: true })
    .describe('Mentions written before this moment are left out.'),
});

export const guestMentionsSchema = z.object({
  viewerLogin: z
    .string()
    .min(1)
    .describe('The person the token acts as, whom the searches were made for.'),
  mentions: z
    .array(mentionSchema)
    .describe('Only text that names `viewerLogin`, quoted or not.'),
  truncated: z
    .boolean()
    .describe('True when more matched than one read looks at.'),
  resumeFrom: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe(
      'Null unless `truncated`, then the moment through which everything was read, where the next read starts.',
    ),
});

export type GuestMentionQuery = z.infer<typeof guestMentionQuerySchema>;
export type GuestMentions = z.infer<typeof guestMentionsSchema>;
