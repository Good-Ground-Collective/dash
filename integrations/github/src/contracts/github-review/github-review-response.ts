import { z } from 'zod';

/** A pull request's `latestReviews` node. The author's `__typename` tells a bot account from a person. */
export const githubReviewNodeSchema = z.object({
  author: z
    .object({ __typename: z.string().optional(), login: z.string().min(1) })
    .nullable()
    .transform((author) => ({
      login: author?.login ?? 'ghost',
      bot: author?.__typename === 'Bot',
    })),
  state: z.enum([
    'PENDING',
    'COMMENTED',
    'APPROVED',
    'CHANGES_REQUESTED',
    'DISMISSED',
  ]),
  submittedAt: z.iso.datetime({ offset: true }).nullable(),
  commit: z.object({ oid: z.string().min(1) }).nullable(),
});
