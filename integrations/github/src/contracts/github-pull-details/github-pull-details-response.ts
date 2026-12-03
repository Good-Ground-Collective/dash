import type { PullRequestRequestedReviewer } from '@dash/integrations-core';
import { z } from 'zod';

import { githubRateLimitSchema } from '#src/contracts/github-rate-limit/github-rate-limit.ts';

const actorSchema = z.object({
  login: z.string(),
  avatarUrl: z.string().nullable().optional(),
});

/** GitHub nulls the author of a deleted account. */
const nullableActorSchema = actorSchema.nullable();

function connectionSchema<Node extends z.ZodType>(node: Node) {
  return z
    .object({
      totalCount: z.int().nonnegative(),
      nodes: z.array(node.nullable()).nullable(),
    })
    .nullable();
}

const timeSchema = z.iso.datetime({ offset: true });

const githubSubmittedReviewStateSchema = z.enum([
  'APPROVED',
  'CHANGES_REQUESTED',
  'COMMENTED',
  'DISMISSED',
]);

const githubCommentNodeSchema = z.object({
  url: z.string(),
  createdAt: timeSchema,
  body: z.string(),
  bodyHTML: z.string(),
  author: nullableActorSchema,
});

const githubReviewNodeSchema = z.object({
  url: z.string(),
  state: githubSubmittedReviewStateSchema.or(z.literal('PENDING')),
  body: z.string(),
  bodyHTML: z.string(),
  submittedAt: timeSchema.nullable(),
  commit: z.object({ oid: z.string() }).nullable(),
  author: nullableActorSchema,
});

const githubOpinionatedReviewNodeSchema = z.object({
  state: githubSubmittedReviewStateSchema,
  submittedAt: timeSchema.nullable(),
  author: z.object({ login: z.string() }).nullable(),
});

/** A reviewer as GitHub's union gives it. A kind this schema doesn't know parses to null, and is left out of the details. */
const githubRequestedReviewerSchema = z
  .looseObject({
    __typename: z.string(),
    login: z.string().optional(),
    slug: z.string().optional(),
  })
  .transform((reviewer): PullRequestRequestedReviewer | null => {
    if (reviewer.__typename === 'Team' && reviewer.slug !== undefined) {
      return { kind: 'team', name: reviewer.slug };
    }
    if (
      ['User', 'Bot', 'Mannequin'].includes(reviewer.__typename) &&
      reviewer.login !== undefined
    ) {
      return { kind: 'user', name: reviewer.login };
    }
    return null;
  });

const githubClosingIssueNodeSchema = z.object({
  number: z.int(),
  title: z.string(),
  url: z.string(),
  repository: z.object({ nameWithOwner: z.string() }),
});

/** The issues a pull request closes when it merges, as `closingIssuesReferences` gives them. */
export const githubClosingIssuesSchema = connectionSchema(
  githubClosingIssueNodeSchema,
);

export type GithubClosingIssues = z.infer<typeof githubClosingIssuesSchema>;

export const githubPullDetailsNodeSchema = z.object({
  body: z.string(),
  bodyHTML: z.string(),
  comments: connectionSchema(githubCommentNodeSchema),
  reviews: connectionSchema(githubReviewNodeSchema),
  latestOpinionatedReviews: connectionSchema(githubOpinionatedReviewNodeSchema),
  reviewRequests: connectionSchema(
    z.object({ requestedReviewer: githubRequestedReviewerSchema.nullable() }),
  ),
  closingIssuesReferences: githubClosingIssuesSchema,
});

export const githubPullDetailsDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
  repository: z
    .object({
      pullRequest: githubPullDetailsNodeSchema
        .nullable()
        .describe(
          'Null when the repository has no pull request with that number.',
        ),
    })
    .nullable()
    .describe('Null when GitHub hides the repository from the token.'),
});

export type GithubPullDetailsNode = z.infer<typeof githubPullDetailsNodeSchema>;
