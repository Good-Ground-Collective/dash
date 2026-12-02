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

const githubReviewStateSchema = z.enum([
  'APPROVED',
  'CHANGES_REQUESTED',
  'COMMENTED',
  'DISMISSED',
  'PENDING',
]);

const githubCommentNodeSchema = z.object({
  url: z.string(),
  createdAt: timeSchema,
  body: z.string(),
  author: nullableActorSchema,
});

const githubReviewNodeSchema = z.object({
  url: z.string(),
  state: githubReviewStateSchema,
  body: z.string(),
  submittedAt: timeSchema.nullable(),
  commit: z.object({ oid: z.string() }).nullable(),
  author: nullableActorSchema,
});

const githubOpinionatedReviewNodeSchema = z.object({
  state: githubReviewStateSchema,
  submittedAt: timeSchema.nullable(),
  author: z.object({ login: z.string() }).nullable(),
});

/** A reviewer as GitHub's union gives it. A type this schema doesn't know still parses, and is left out of the details. */
const githubRequestedReviewerSchema = z.looseObject({
  __typename: z.string(),
  login: z.string().optional(),
  slug: z.string().optional(),
  name: z.string().optional(),
});

const githubClosingIssueNodeSchema = z.object({
  number: z.int(),
  title: z.string(),
  url: z.string(),
  repository: z.object({ nameWithOwner: z.string() }),
});

export const githubPullDetailsNodeSchema = z.object({
  comments: connectionSchema(githubCommentNodeSchema),
  reviews: connectionSchema(githubReviewNodeSchema),
  latestOpinionatedReviews: connectionSchema(githubOpinionatedReviewNodeSchema),
  reviewRequests: connectionSchema(
    z.object({ requestedReviewer: githubRequestedReviewerSchema.nullable() }),
  ),
  closingIssuesReferences: connectionSchema(githubClosingIssueNodeSchema),
});

/** `repository` is null when GitHub hides it from the token, and `pullRequest` when the number has none. */
export const githubPullDetailsDataSchema = z.object({
  rateLimit: githubRateLimitSchema,
  repository: z
    .object({ pullRequest: githubPullDetailsNodeSchema.nullable() })
    .nullable(),
});

export type GithubPullDetailsNode = z.infer<typeof githubPullDetailsNodeSchema>;
