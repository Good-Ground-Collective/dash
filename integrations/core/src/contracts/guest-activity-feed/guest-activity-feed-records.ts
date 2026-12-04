import { z } from 'zod';

import { activitySchema } from '#src/contracts/activity-feed-records.ts';

export const guestReadQuerySchema = z.object({
  connectionId: z
    .uuid()
    .describe(
      'The connection the token belongs to. Providers keep what they remember between reads, such as the validators for conditional requests, under it and never share it with another connection.',
    ),
  organization: z.string().min(1).describe('The organization to read.'),
  token: z
    .string()
    .min(1)
    .describe('The person’s token, in the clear, for this read only.'),
});

export const guestDefaultBranchWatchSchema = z.object({
  covers: z
    .custom<(repository: string) => boolean>(
      (value) => value instanceof Function,
    )
    .nullable()
    .describe(
      'Whether the person’s watch rules cover a repository, given as `owner/name`. Null when no rule could cover this organization, so its repositories are not listed.',
    ),
  watched: z
    .array(z.string().min(1))
    .describe(
      'Repositories as `owner/name` the person asked to keep watching, read whether or not a rule covers them.',
    ),
  failing: z
    .array(z.string().min(1))
    .describe(
      'Repositories as `owner/name` whose default branch was failing at the last read. Read ahead of the rest, when a watch covers them.',
    ),
});

export const guestActivityQuerySchema = guestReadQuerySchema.extend({
  defaultBranches: guestDefaultBranchWatchSchema
    .optional()
    .describe(
      'Which default branches to read. Left out, no default branch is read.',
    ),
  since: z.iso
    .datetime({ offset: true })
    .optional()
    .describe(
      'The oldest merge or release worth reading, as an installation’s query says it. Left out, no merged pull request or release is read.',
    ),
});

/** What one token shows of a person’s work in one organization, in the same shape an installation shows. Default branches are read only for the repositories the person watches; merged pull requests are the person’s own, and releases are those of the repositories the read touched. */
export const guestActivitySchema = activitySchema.extend({
  viewerLogin: z
    .string()
    .min(1)
    .describe(
      'The person the token acts as, which the searches were made for.',
    ),
  defaultBranchNotice: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'What a person should be told about how far the default-branch read reached, as a sentence: repositories a watch matched beyond the read cap, or an organization list the token could not read. Null when the read reached every repository a watch covers.',
    ),
});

export type GuestDefaultBranchWatch = z.infer<
  typeof guestDefaultBranchWatchSchema
>;
export type GuestActivityQuery = z.infer<typeof guestActivityQuerySchema>;
export type GuestActivity = z.infer<typeof guestActivitySchema>;
