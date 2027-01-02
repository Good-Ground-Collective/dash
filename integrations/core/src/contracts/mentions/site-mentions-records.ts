import { z } from 'zod';

import { mentionSchema } from '#src/contracts/mentions/mention-records.ts';
import { siteLoginSchema } from '#src/contracts/site-login/site-login.ts';

const siteMentionWindowSchema = z.object({
  site: z.string().min(1).describe('An address already in its proper form.'),
  accountId: z
    .string()
    .min(1)
    .describe('The account the login acts as, whom the read is for.'),
  since: z.iso
    .datetime({ offset: true })
    .describe(
      'Only comments written since then are kept, and only issues updated since then are read unless `updatedFrom` says otherwise.',
    ),
  updatedFrom: z.iso
    .datetime({ offset: true })
    .optional()
    .describe(
      'Where the search for issues starts when a cut-short read is being continued, instead of `since`.',
    ),
});

export const siteMentionQuerySchema =
  siteMentionWindowSchema.and(siteLoginSchema);

export const siteMentionsSchema = z.object({
  mentions: z
    .array(mentionSchema)
    .describe('Only comments written since `since` that name `accountId`.'),
  truncated: z
    .boolean()
    .describe('True when more issues were updated than one read looks at.'),
  resumeFrom: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe(
      'Null unless `truncated`, then the update time of the last issue read, where the next read searches from.',
    ),
});

export type SiteMentionQuery = z.infer<typeof siteMentionQuerySchema>;
export type SiteMentions = z.infer<typeof siteMentionsSchema>;
