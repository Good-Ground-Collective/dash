import {
  type ActivityReview,
  activityReviewSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

import { GithubAuthorKind } from '#src/contracts/github-author/github-author-kind.ts';

/** A pull request's `latestReviews` node. The author's `__typename`, read by `GithubAuthorKind`, tells a bot account from a person. */
export const githubReviewNodeSchema = z.object({
  author: z
    .object({ __typename: z.string().optional(), login: z.string().min(1) })
    .nullable()
    .transform((author) => ({
      login: author?.login ?? 'ghost',
      bot: GithubAuthorKind.isBot({
        login: author?.login,
        type: author?.__typename,
      }),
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

/**
 * `GET /repos/{owner}/{repo}/pulls/{number}/reviews`, oldest first: every submitted review.
 * Pending reviews have no `submitted_at` and are dropped, and a deleted reviewer reads as `ghost`.
 */
export const githubGuestReviewsSchema = z
  .array(
    z.object({
      user: z
        .object({ login: z.string().min(1), type: z.string().optional() })
        .nullable(),
      state: z.string(),
      commit_id: z.string().min(1).nullable(),
      submitted_at: z.iso.datetime({ offset: true }).nullish(),
    }),
  )
  .transform((reviews): ActivityReview[] =>
    reviews.flatMap((review) => {
      const parsed = activityReviewSchema.safeParse({
        login: review.user?.login ?? 'ghost',
        bot: GithubAuthorKind.isBot({
          login: review.user?.login,
          type: review.user?.type,
        }),
        state: review.state,
        commitSha: review.commit_id,
        submittedAt: review.submitted_at ?? undefined,
      });
      return parsed.success ? [parsed.data] : [];
    }),
  );
